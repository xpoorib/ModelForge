import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { AuditService } from '../audit/audit.service';
import { MlClientService } from '../ml/ml-client.service';
import { mapRow, mapRows } from '../database/row-mapper';

@Injectable()
export class RegistryService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly ml: MlClientService,
  ) {}

  async list(workspaceId: string, modelId?: string) {
    const params: unknown[] = [workspaceId];
    let where = 'workspace_id = $1';
    if (modelId) {
      where += ' AND model_id = $2';
      params.push(modelId);
    }
    const rows = await this.db.queryMany<Record<string, unknown>>(
      `SELECT * FROM model_versions WHERE ${where} ORDER BY created_at DESC`,
      params,
    );
    return mapRows(rows, 'model_versions');
  }

  async get(id: string) {
    const row = await this.db.queryOne<Record<string, unknown>>(
      `SELECT mv.*, d.name AS dataset_name
       FROM model_versions mv LEFT JOIN datasets d ON d.id = mv.dataset_id
       WHERE mv.id = $1`,
      [id],
    );
    if (!row) throw new NotFoundException('Model version not found');
    const deployments = await this.db.queryMany<Record<string, unknown>>(
      'SELECT id, environment, status, version, is_active, endpoint_path FROM deployments WHERE model_version_id = $1',
      [id],
    );
    return { ...mapRow(row, 'model_versions'), deployments: mapRows(deployments) };
  }

  async getModelCard(id: string) {
    const model = await this.db.queryOne<Record<string, unknown>>(
      'SELECT * FROM model_versions WHERE id = $1',
      [id],
    );
    if (!model) throw new NotFoundException('Model version not found');
    return JSON.parse(model.model_card_json as string);
  }

  async getCode(id: string) {
    const model = await this.db.queryOne<Record<string, unknown>>(
      'SELECT * FROM model_versions WHERE id = $1',
      [id],
    );
    if (!model) throw new NotFoundException('Model version not found');
    let code = model.code as string;
    if (!code) {
      const plan = await this.db.queryOne<Record<string, unknown>>(
        'SELECT * FROM model_plans WHERE request_id = $1 LIMIT 1',
        [model.model_id],
      );
      if (plan) {
        const generated = await this.ml.generateCode({ plan, modelClass: model.model_class as string });
        code = generated.code;
        await this.db.query('UPDATE model_versions SET code = $1 WHERE id = $2', [code, id]);
      }
    }
    return { code };
  }

  async approve(id: string, actor: { userId: string; email: string }) {
    const model = await this.db.queryOne<Record<string, unknown>>(
      'SELECT * FROM model_versions WHERE id = $1',
      [id],
    );
    if (!model) throw new NotFoundException('Model version not found');
    if (model.status !== 'EVALUATED') {
      throw new BadRequestException('Only evaluated models can be approved');
    }
    const updated = mapRow((await this.db.queryOne<Record<string, unknown>>(
      `UPDATE model_versions SET status = 'APPROVED', updated_at = now() WHERE id = $1 RETURNING *`,
      [id],
    ))!, 'model_versions');
    await this.audit.record({
      workspaceId: model.workspace_id as string,
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: 'MODEL_APPROVED',
      resourceType: 'MODEL_VERSION',
      resourceId: id,
    });
    return updated;
  }

  async reject(id: string, reason: string, actor: { userId: string; email: string }) {
    const model = await this.db.queryOne<Record<string, unknown>>(
      'SELECT * FROM model_versions WHERE id = $1',
      [id],
    );
    if (!model) throw new NotFoundException('Model version not found');
    const updated = mapRow((await this.db.queryOne<Record<string, unknown>>(
      `UPDATE model_versions SET status = 'DRAFT', updated_at = now() WHERE id = $1 RETURNING *`,
      [id],
    ))!, 'model_versions');
    await this.audit.record({
      workspaceId: model.workspace_id as string,
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: 'MODEL_REJECTED',
      resourceType: 'MODEL_VERSION',
      resourceId: id,
      metadata: { reason },
    });
    return updated;
  }

  async generateModelCard(id: string, actor: { userId: string; email: string }) {
    const model = await this.db.queryOne<Record<string, unknown>>(
      'SELECT * FROM model_versions WHERE id = $1',
      [id],
    );
    if (!model) throw new NotFoundException('Model version not found');
    const card = await this.ml.generateModelCard({ modelVersion: model });
    const updated = await this.db.queryOne<Record<string, unknown>>(
      `UPDATE model_versions SET model_card_json = $1::jsonb, updated_at = now() WHERE id = $2 RETURNING *`,
      [JSON.stringify(card), id],
    );
    await this.audit.record({
      workspaceId: model.workspace_id as string,
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: 'MODEL_CARD_GENERATED',
      resourceType: 'MODEL_VERSION',
      resourceId: id,
    });
    return JSON.parse(updated!.model_card_json as string);
  }

  async compare(workspaceId: string, modelId?: string) {
    const params: unknown[] = [workspaceId];
    let where = "status IN ('EVALUATED', 'APPROVED', 'DEPLOYED')";
    if (modelId) {
      where += ' AND model_id = $1';
      params.push(modelId);
    }
    const rows = await this.db.queryMany<Record<string, unknown>>(
      `SELECT * FROM model_versions WHERE workspace_id = $1 AND ${where} ORDER BY created_at DESC`,
      params,
    );
    const models = mapRows(rows, 'model_versions');

    let recommendedId: string | null = null;
    let bestScore = -Infinity;
    for (const m of models) {
      const score = this.primaryScore(m.metrics as Record<string, number>, m.task as string);
      if (score > bestScore) {
        bestScore = score;
        recommendedId = m.id as string;
      }
    }

    return models.map((m) => ({
      modelId: m.id,
      version: m.version,
      name: m.name,
      status: m.status,
      task: m.task,
      metrics: m.metrics as Record<string, number>,
      trainingTimeSec: 0,
      featureImportance: m.featureImportance as { feature: string; importance: number }[],
      recommended: m.id === recommendedId,
    }));
  }

  private primaryScore(metrics: Record<string, number>, task: string): number {
    switch (task) {
      case 'CLASSIFICATION':
      case 'TEXT_CLASSIFICATION':
        return metrics.f1 ?? metrics.accuracy ?? metrics.rocAuc ?? 0;
      case 'REGRESSION':
      case 'FORECASTING':
        return metrics.r2 ?? -(metrics.rmse ?? Infinity);
      case 'CLUSTERING':
        return metrics.silhouette ?? 0;
      default:
        return Object.values(metrics)[0] ?? 0;
    }
  }
}

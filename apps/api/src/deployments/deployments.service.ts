import {
  Injectable,
  NotFoundException,
  BadRequestException,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DatabaseService } from '../database/database.service';
import { AuditService } from '../audit/audit.service';
import { MlClientService } from '../ml/ml-client.service';
import { DeploymentEnvironment } from '@modelforge/shared';
import { mapRow, mapRows } from '../database/row-mapper';

@Injectable()
export class DeploymentsService {
  private readonly logger = new Logger(DeploymentsService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly ml: MlClientService,
    private readonly config: ConfigService,
  ) {}

  async list(workspaceId: string) {
    const rows = await this.db.queryMany<Record<string, unknown>>(
      `SELECT d.*, mv.name AS model_name, mv.version AS model_version, mv.model_class
       FROM deployments d JOIN model_versions mv ON mv.id = d.model_version_id
       WHERE d.workspace_id = $1 ORDER BY d.created_at DESC`,
      [workspaceId],
    );
    return mapRows(rows);
  }

  async get(id: string) {
    const row = await this.db.queryOne<Record<string, unknown>>(
      `SELECT d.*, mv.name AS model_name, mv.version AS model_version, mv.model_class, mv.artifact_key
       FROM deployments d JOIN model_versions mv ON mv.id = d.model_version_id
       WHERE d.id = $1`,
      [id],
    );
    if (!row) throw new NotFoundException('Deployment not found');
    const snapshots = await this.db.queryMany<Record<string, unknown>>(
      'SELECT * FROM monitoring_snapshots WHERE deployment_id = $1 ORDER BY timestamp DESC LIMIT 50',
      [id],
    );
    return { ...mapRow(row), monitoringSnapshots: mapRows(snapshots) };
  }

  async deploy(
    modelVersionId: string,
    input: { environment: DeploymentEnvironment; authRequired?: boolean; rateLimitPerMinute?: number },
    actor: { userId: string; email: string },
  ) {
    const model = await this.db.queryOne<Record<string, unknown>>(
      'SELECT * FROM model_versions WHERE id = $1',
      [modelVersionId],
    );
    if (!model) throw new NotFoundException('Model version not found');
    if (model.status !== 'APPROVED') {
      throw new BadRequestException('Only approved models can be deployed');
    }

    const existing = await this.db.queryOne<Record<string, unknown>>(
      'SELECT * FROM deployments WHERE model_version_id = $1 AND environment = $2 ORDER BY version DESC LIMIT 1',
      [modelVersionId, input.environment],
    );
    const version = existing ? (existing.version as number) + 1 : 1;
    const baseUrl = this.config.get<string>('API_BASE_URL') || 'http://localhost:4000';

    const dep = await this.db.queryOne<Record<string, unknown>>(
      `INSERT INTO deployments
        (model_version_id, workspace_id, environment, endpoint_path, base_url, status, auth_required, rate_limit_per_minute, version, is_active)
       VALUES ($1, $2, $3, $4, $5, 'DEPLOYING', $6, $7, $8, TRUE) RETURNING *`,
      [
        modelVersionId,
        model.workspace_id,
        input.environment,
        `/v1/predictions/${model.id}`,
        baseUrl,
        input.authRequired ?? true,
        input.rateLimitPerMinute ?? 60,
        version,
      ],
    );

    if (existing) {
      await this.db.query(
        `UPDATE deployments SET is_active = FALSE, status = 'INACTIVE'
         WHERE model_version_id = $1 AND environment = $2 AND id <> $3`,
        [modelVersionId, input.environment, dep!.id],
      );
    }

    await this.db.query(
      `UPDATE model_versions SET status = 'DEPLOYED', is_active = TRUE, updated_at = now() WHERE id = $1`,
      [modelVersionId],
    );
    await this.db.query(
      `UPDATE deployments SET status = 'ACTIVE' WHERE id = $1`,
      [dep!.id],
    );

    await this.audit.record({
      workspaceId: model.workspace_id as string,
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: 'MODEL_DEPLOYED',
      resourceType: 'DEPLOYMENT',
      resourceId: dep!.id as string,
      metadata: { environment: input.environment, version },
    });

    return this.get(dep!.id as string);
  }

  async rollback(deploymentId: string, actor: { userId: string; email: string }) {
    const dep = await this.db.queryOne<Record<string, unknown>>(
      'SELECT * FROM deployments WHERE id = $1',
      [deploymentId],
    );
    if (!dep) throw new NotFoundException('Deployment not found');

    const previous = await this.db.queryOne<Record<string, unknown>>(
      `SELECT * FROM deployments
       WHERE workspace_id = $1 AND environment = $2 AND id <> $3 AND is_active = TRUE
       ORDER BY version DESC LIMIT 1`,
      [dep.workspace_id, dep.environment, deploymentId],
    );

    await this.db.query(
      `UPDATE deployments SET status = 'ROLLED_BACK', is_active = FALSE WHERE id = $1`,
      [deploymentId],
    );
    if (previous) {
      await this.db.query(
        `UPDATE deployments SET status = 'ACTIVE', is_active = TRUE WHERE id = $1`,
        [previous.id],
      );
    }

    await this.audit.record({
      workspaceId: dep.workspace_id as string,
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: 'DEPLOYMENT_ROLLED_BACK',
      resourceType: 'DEPLOYMENT',
      resourceId: deploymentId,
      metadata: { rolledBackTo: previous?.id ?? null },
    });

    return { success: true, rolledBackTo: previous?.id ?? null };
  }

  async setInactive(deploymentId: string, actor: { userId: string; email: string }) {
    const dep = await this.db.queryOne<Record<string, unknown>>(
      'SELECT * FROM deployments WHERE id = $1',
      [deploymentId],
    );
    if (!dep) throw new NotFoundException('Deployment not found');
    await this.db.query(
      `UPDATE deployments SET is_active = FALSE, status = 'INACTIVE' WHERE id = $1`,
      [deploymentId],
    );
    await this.audit.record({
      workspaceId: dep.workspace_id as string,
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: 'DEPLOYMENT_INACTIVATED',
      resourceType: 'DEPLOYMENT',
      resourceId: deploymentId,
    });
    return { success: true };
  }

  async predict(deploymentId: string, input: unknown, actor: { userId: string }) {
    const dep = await this.db.queryOne<Record<string, unknown>>(
      `SELECT d.*, mv.artifact_key
       FROM deployments d JOIN model_versions mv ON mv.id = d.model_version_id
       WHERE d.id = $1`,
      [deploymentId],
    );
    if (!dep) throw new NotFoundException('Deployment not found');
    if (!dep.is_active || dep.status !== 'ACTIVE') {
      throw new BadRequestException('Deployment is not active');
    }

    const start = Date.now();
    try {
      const result = await this.ml.predict({
        artifactKey: dep.artifact_key as string,
        input,
      });
      const latencyMs = Date.now() - start;
      await this.audit.record({
        workspaceId: dep.workspace_id as string,
        actorUserId: actor.userId,
        action: 'PREDICTION_REQUESTED',
        resourceType: 'DEPLOYMENT',
        resourceId: deploymentId,
        metadata: { latencyMs, success: true },
      });
      this.captureSnapshot(dep.id as string, latencyMs, false);
      return { prediction: result, latencyMs };
    } catch (e) {
      const latencyMs = Date.now() - start;
      await this.audit.record({
        workspaceId: dep.workspace_id as string,
        actorUserId: actor.userId,
        action: 'PREDICTION_FAILED',
        resourceType: 'DEPLOYMENT',
        resourceId: deploymentId,
        metadata: { latencyMs, error: (e as Error).message },
      });
      this.captureSnapshot(dep.id as string, latencyMs, true);
      throw e;
    }
  }

  async predictBatch(deploymentId: string, storageKey: string, jobId: string, actor: { userId: string }) {
    const dep = await this.db.queryOne<Record<string, unknown>>(
      `SELECT d.*, mv.artifact_key
       FROM deployments d JOIN model_versions mv ON mv.id = d.model_version_id
       WHERE d.id = $1`,
      [deploymentId],
    );
    if (!dep) throw new NotFoundException('Deployment not found');
    const result = await this.ml.predictBatch({
      artifactKey: dep.artifact_key as string,
      storageKey,
      jobId,
    });
    await this.audit.record({
      workspaceId: dep.workspace_id as string,
      actorUserId: actor.userId,
      action: 'BATCH_PREDICTION_REQUESTED',
      resourceType: 'DEPLOYMENT',
      resourceId: deploymentId,
      metadata: { jobId },
    });
    return result;
  }

  async getMonitoring(workspaceId: string) {
    const deployments = await this.db.queryMany<Record<string, unknown>>(
      `SELECT d.id AS deployment_id, d.environment, d.endpoint_path, mv.name AS model_name, mv.artifact_key
       FROM deployments d JOIN model_versions mv ON mv.id = d.model_version_id
       WHERE d.workspace_id = $1 AND d.is_active = TRUE`,
      [workspaceId],
    );
    const result = [];
    for (const d of deployments) {
      const snapshots = await this.db.queryMany<Record<string, unknown>>(
        'SELECT * FROM monitoring_snapshots WHERE deployment_id = $1 ORDER BY timestamp DESC LIMIT 200',
        [d.deployment_id],
      );
      result.push({
        deploymentId: d.deployment_id,
        modelName: d.model_name,
        environment: d.environment,
        endpointPath: d.endpoint_path,
        snapshots: mapRows(snapshots),
      });
    }
    return result;
  }

  private async captureSnapshot(deploymentId: string, latencyMs: number, error: boolean) {
    try {
      const latest = await this.db.queryOne<Record<string, unknown>>(
        'SELECT * FROM monitoring_snapshots WHERE deployment_id = $1 ORDER BY timestamp DESC LIMIT 1',
        [deploymentId],
      );
      if (latest && Date.now() - new Date(latest.timestamp as string).getTime() < 60_000) {
        const predictionCount = (latest.prediction_count as number) + 1;
        const errorCount = error ? 1 : 0;
        const avgLatencyMs =
          ((latest.avg_latency_ms as number) * (latest.prediction_count as number) + latencyMs) / predictionCount;
        await this.db.query(
          `UPDATE monitoring_snapshots
           SET prediction_count = $1, error_rate = $2, avg_latency_ms = $3
           WHERE id = $4`,
          [predictionCount, errorCount / predictionCount, avgLatencyMs, latest.id],
        );
      } else {
        await this.db.query(
          `INSERT INTO monitoring_snapshots (deployment_id, prediction_count, error_rate, avg_latency_ms, p95_latency_ms, data_drift_score, prediction_drift_score)
           VALUES ($1, 1, $2, $3, $3, 0, 0)`,
          [deploymentId, error ? 1 : 0, latencyMs],
        );
      }
    } catch (e) {
      this.logger.warn(`Failed to capture monitoring snapshot: ${(e as Error).message}`);
    }
  }
}

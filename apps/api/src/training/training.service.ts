import { Injectable, NotFoundException, BadRequestException, Logger } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { MlClientService } from '../ml/ml-client.service';
import { AuditService } from '../audit/audit.service';
import { mapRow, mapRows } from '../database/row-mapper';

@Injectable()
export class TrainingService {
  private readonly logger = new Logger(TrainingService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly ml: MlClientService,
    private readonly audit: AuditService,
  ) {}

  async listJobs(workspaceId: string, requestId?: string) {
    const params: unknown[] = [workspaceId];
    let where = 'workspace_id = $1';
    if (requestId) {
      where += ' AND request_id = $2';
      params.push(requestId);
    }
    const rows = await this.db.queryMany<Record<string, unknown>>(
      `SELECT * FROM training_jobs WHERE ${where} ORDER BY created_at DESC`,
      params,
    );
    return mapRows(rows, 'training_jobs');
  }

  async getJob(id: string) {
    const job = await this.db.queryOne<Record<string, unknown>>(
      'SELECT * FROM training_jobs WHERE id = $1',
      [id],
    );
    if (!job) throw new NotFoundException('Training job not found');
    return mapRow(job, 'training_jobs');
  }

  async getJobStatus(id: string) {
    const job = await this.getJob(id);
    if (job.status === 'RUNNING' || job.status === 'QUEUED') {
      try {
        const remote = await this.ml.getTrainingStatus(id);
        const remoteStatus = (remote as { status?: string }).status;
        const progress = (remote as { progress?: number }).progress ?? job.progress;
        const stage = (remote as { currentStage?: string }).currentStage ?? job.currentStage;
        return mapRow((await this.db.queryOne<Record<string, unknown>>(
          `UPDATE training_jobs SET status = $1, progress = $2, current_stage = $3,
           started_at = COALESCE(started_at, now()) WHERE id = $4 RETURNING *`,
          [remoteStatus || job.status, progress, stage, id],
        ))!, 'training_jobs');
      } catch {
        return job;
      }
    }
    return job;
  }

  async startTraining(requestId: string, actor: { userId: string; email: string }, tuning: { method: 'grid' | 'random' | 'bayesian'; iterations: number }) {
    const request = await this.db.queryOne<Record<string, unknown>>(
      `SELECT br.*, mp.*, d.storage_key, d.version AS dataset_version
       FROM build_requests br
       LEFT JOIN model_plans mp ON mp.request_id = br.id
       LEFT JOIN datasets d ON d.id = br.dataset_id
       WHERE br.id = $1`,
      [requestId],
    );
    if (!request) throw new NotFoundException('Build request not found');
    if (!request.id) throw new BadRequestException('Generate a plan before training');
    if (!request.dataset_id) throw new BadRequestException('Attach a dataset before training');

    const modelCandidates = (JSON.parse(request.model_candidates_json as string) as unknown[]) ?? [];
    if (modelCandidates.length === 0) {
      throw new BadRequestException('Plan has no model candidates');
    }

    const job = await this.db.queryOne<Record<string, unknown>>(
      `INSERT INTO training_jobs (request_id, workspace_id, dataset_id, dataset_version, status, progress, current_stage)
       VALUES ($1, $2, $3, $4, 'QUEUED', 0, 'QUEUED') RETURNING *`,
      [requestId, request.workspace_id, request.dataset_id, request.dataset_version],
    );

    await this.audit.record({
      workspaceId: request.workspace_id as string,
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: 'TRAINING_STARTED',
      resourceType: 'TRAINING_JOB',
      resourceId: job!.id as string,
      metadata: { tuning },
    });

    this.runTrainingJob(job!.id as string, {
      datasetKey: request.storage_key as string,
      datasetVersion: request.dataset_version as number,
      plan: request,
      modelCandidates,
      tuning,
      requestRow: request,
    }).catch((e) => this.logger.error(`Training job ${job!.id} crashed: ${(e as Error).message}`));

    return this.getJob(job!.id as string);
  }

  private async runTrainingJob(jobId: string, ctx: {
    datasetKey: string;
    datasetVersion: number;
    plan: Record<string, unknown>;
    modelCandidates: unknown[];
    tuning: { method: 'grid' | 'random' | 'bayesian'; iterations: number };
    requestRow: Record<string, unknown>;
  }) {
    await this.db.query(
      `UPDATE training_jobs SET status = 'RUNNING', current_stage = 'PREPROCESSING', progress = 5, started_at = now() WHERE id = $1`,
      [jobId],
    );

    try {
      const result = await this.ml.train({
        jobId,
        datasetKey: ctx.datasetKey,
        datasetVersion: ctx.datasetVersion,
        plan: ctx.plan,
        modelCandidates: ctx.modelCandidates,
        tuning: ctx.tuning,
      });

      const metrics = (result as { metrics?: Record<string, number> }).metrics ?? {};
      const bestModel = (result as { bestModel?: { artifactKey: string; modelClass: string; metrics: Record<string, number>; featureImportance: { feature: string; importance: number }[]; hyperparameters?: unknown } }).bestModel;

      await this.db.query(
        `UPDATE training_jobs SET status = 'SUCCEEDED', progress = 100, current_stage = 'COMPLETE',
         metrics_json = $1::jsonb, logs_json = $2::jsonb, finished_at = now() WHERE id = $3`,
        [JSON.stringify(metrics), JSON.stringify((result as { logs?: string[] }).logs ?? []), jobId],
      );

      if (bestModel) {
        const request = ctx.requestRow;
        const existing = await this.db.queryOne<Record<string, unknown>>(
          `SELECT * FROM model_versions WHERE workspace_id = $1 AND name = $2 ORDER BY version DESC LIMIT 1`,
          [request.workspace_id, (request.prompt as string).slice(0, 40)],
        );
        const version = existing ? (existing.version as number) + 1 : 1;
        await this.db.query(
          `INSERT INTO model_versions
            (model_id, workspace_id, name, version, task, model_class, status, metrics_json, feature_importance_json,
             dataset_id, dataset_version, hyperparameters_json, artifact_key, code, model_card_json, created_by)
           VALUES ($1, $2, $3, $4, $5, $6, 'EVALUATED', $7::jsonb, $8::jsonb, $9, $10, $11::jsonb, $12, $13, $14::jsonb, $15)`,
          [
            existing?.model_id ?? jobId,
            request.workspace_id,
            (request.prompt as string).slice(0, 40),
            version,
            (ctx.plan.problem_type as string) || 'CLASSIFICATION',
            bestModel.modelClass,
            JSON.stringify(bestModel.metrics),
            JSON.stringify(bestModel.featureImportance),
            request.dataset_id,
            ctx.datasetVersion,
            JSON.stringify(bestModel.hyperparameters ?? {}),
            bestModel.artifactKey,
            (result as { code?: string }).code ?? '',
            JSON.stringify((result as { modelCard?: unknown }).modelCard ?? {}),
            request.created_by,
          ],
        );
      }

      await this.audit.record({
        resourceType: 'TRAINING_JOB',
        resourceId: jobId,
        action: 'TRAINING_COMPLETED',
        metadata: { metrics },
      });
    } catch (e) {
      await this.db.query(
        `UPDATE training_jobs SET status = 'FAILED', current_stage = 'FAILED', finished_at = now() WHERE id = $1`,
        [jobId],
      );
      await this.audit.record({
        resourceType: 'TRAINING_JOB',
        resourceId: jobId,
        action: 'TRAINING_FAILED',
        metadata: { error: (e as Error).message },
      });
      this.logger.error(`Training job ${jobId} failed: ${(e as Error).message}`);
    }
  }

  async cancelTraining(jobId: string) {
    try {
      await this.ml.cancelTraining(jobId);
    } catch {
      // ML service may already be done; fall through to DB update.
    }
    return mapRow((await this.db.queryOne<Record<string, unknown>>(
      `UPDATE training_jobs SET status = 'CANCELLED', finished_at = now(), current_stage = 'CANCELLED' WHERE id = $1 RETURNING *`,
      [jobId],
    ))!, 'training_jobs');
  }
}

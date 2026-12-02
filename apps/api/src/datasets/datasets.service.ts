import {
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { StorageService } from '../storage/storage.service';
import { AuditService } from '../audit/audit.service';
import { MlClientService } from '../ml/ml-client.service';
import { DatasetSource } from '@modelforge/shared';
import { mapRow, mapRows } from '../database/row-mapper';

export interface UploadDatasetInput {
  name: string;
  description?: string;
  source: DatasetSource;
  content: Buffer;
  contentType?: string;
  tags?: string[];
}

@Injectable()
export class DatasetsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly storage: StorageService,
    private readonly ml: MlClientService,
    private readonly audit: AuditService,
  ) {}

  async list(workspaceId: string) {
    const rows = await this.db.queryMany<Record<string, unknown>>(
      'SELECT * FROM datasets WHERE workspace_id = $1 ORDER BY updated_at DESC',
      [workspaceId],
    );
    return mapRows(rows, 'datasets');
  }

  async get(id: string) {
    const row = await this.db.queryOne<Record<string, unknown>>(
      'SELECT * FROM datasets WHERE id = $1',
      [id],
    );
    if (!row) throw new NotFoundException('Dataset not found');
    return mapRow(row, 'datasets');
  }

  async upload(workspaceId: string, input: UploadDatasetInput, actor: { userId: string; email: string }) {
    const ext = this.extensionFor(input.source);
    const key = this.storage.generateKey('datasets', ext);
    await this.storage.putObject(key, input.content, input.contentType || 'application/octet-stream');

    const existing = await this.db.queryOne<Record<string, unknown>>(
      'SELECT * FROM datasets WHERE workspace_id = $1 AND name = $2 ORDER BY version DESC LIMIT 1',
      [workspaceId, input.name],
    );
    const version = existing ? (existing.version as number) + 1 : 1;

    const row = await this.db.queryOne<Record<string, unknown>>(
      `INSERT INTO datasets (workspace_id, name, description, source, storage_key, row_count, column_count, size_bytes, schema_json, tags, version, created_by)
       VALUES ($1, $2, $3, $4, $5, 0, 0, $6, '[]'::jsonb, $7, $8, $9) RETURNING *`,
      [
        workspaceId,
        input.name,
        input.description ?? '',
        input.source,
        key,
        BigInt(input.content.length),
        input.tags ?? [],
        version,
        actor.userId,
      ],
    );

    try {
      const profile = await this.ml.profileDataset({ storageKey: key, source: input.source });
      const schema = (profile as { columns?: unknown }).columns ?? [];
      const rowCount = (profile as { rowCount?: number }).rowCount ?? 0;
      const columnCount = (profile as { columnCount?: number }).columnCount ?? (schema as unknown[]).length;
      await this.db.query(
        `UPDATE datasets SET row_count = $1, column_count = $2, schema_json = $3::jsonb WHERE id = $4`,
        [rowCount, columnCount, JSON.stringify(schema), row!.id],
      );
    } catch {
      // Profiling deferred; the record is valid without it.
    }

    await this.audit.record({
      workspaceId,
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: 'DATASET_UPLOADED',
      resourceType: 'DATASET',
      resourceId: row!.id as string,
      metadata: { source: input.source, version },
    });

    return this.get(row!.id as string);
  }

  async delete(id: string, actor: { userId: string; email: string }) {
    const ds = await this.get(id);
    await this.storage.deleteObject(ds.storageKey as string);
    await this.db.query('DELETE FROM datasets WHERE id = $1', [id]);
    await this.audit.record({
      workspaceId: ds.workspaceId as string,
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: 'DATASET_DELETED',
      resourceType: 'DATASET',
      resourceId: id,
    });
    return { success: true };
  }

  async profile(id: string, actor: { userId: string; email: string }) {
    const ds = await this.get(id);
    await this.audit.record({
      workspaceId: ds.workspaceId as string,
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: 'DATASET_PROFILING_REQUESTED',
      resourceType: 'DATASET',
      resourceId: id,
    });
    return this.ml.profileDataset({ storageKey: ds.storageKey as string, source: ds.source as string });
  }

  async getContent(id: string): Promise<Buffer> {
    const ds = await this.get(id);
    return this.storage.getObject(ds.storageKey as string);
  }

  private extensionFor(source: DatasetSource): string {
    switch (source) {
      case 'CSV': return 'csv';
      case 'EXCEL': return 'xlsx';
      case 'JSON': return 'json';
      case 'PARQUET': return 'parquet';
      case 'SQL': return 'sql';
      default: return 'bin';
    }
  }
}

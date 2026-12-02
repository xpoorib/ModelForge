import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { mapRow, mapRows } from '../database/row-mapper';

export interface AuditEvent {
  workspaceId?: string | null;
  actorUserId?: string | null;
  actorEmail?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  metadata?: Record<string, unknown>;
  ipAddress?: string | null;
}

/**
 * Writes immutable audit records for security-relevant actions: prompt
 * submissions, AI provider calls, dataset access, training, deployments, and
 * secret usage.
 */
@Injectable()
export class AuditService {
  constructor(private readonly db: DatabaseService) {}

  async record(event: AuditEvent) {
    const result = await this.db.queryOne<Record<string, unknown>>(
      `INSERT INTO audit_logs (workspace_id, actor_user_id, actor_email, action, resource_type, resource_id, metadata_json, ip_address)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)
       RETURNING *`,
      [
        event.workspaceId ?? null,
        event.actorUserId ?? null,
        event.actorEmail ?? null,
        event.action,
        event.resourceType,
        event.resourceId ?? null,
        JSON.stringify(event.metadata ?? {}),
        event.ipAddress ?? null,
      ],
    );
    return mapRow(result!, 'audit_logs');
  }

  async list(params: {
    workspaceId: string;
    action?: string;
    resourceType?: string;
    page: number;
    pageSize: number;
  }) {
    const where: string[] = ['workspace_id = $1'];
    const values: unknown[] = [params.workspaceId];
    let idx = 2;
    if (params.action) {
      where.push(`action = $${idx++}`);
      values.push(params.action);
    }
    if (params.resourceType) {
      where.push(`resource_type = $${idx++}`);
      values.push(params.resourceType);
    }
    const whereSql = where.join(' AND ');

    const total = (await this.db.queryScalar<number>(
      `SELECT COUNT(*) FROM audit_logs WHERE ${whereSql}`,
      values,
    )) ?? 0;

    const offset = (params.page - 1) * params.pageSize;
    const rows = await this.db.queryMany<Record<string, unknown>>(
      `SELECT * FROM audit_logs WHERE ${whereSql} ORDER BY created_at DESC LIMIT $${idx} OFFSET $${idx + 1}`,
      [...values, params.pageSize, offset],
    );
    return {
      data: mapRows(rows, 'audit_logs'),
      total,
      page: params.page,
      pageSize: params.pageSize,
      hasNext: params.page * params.pageSize < total,
    };
  }
}

import {
  Injectable,
  BadRequestException,
  NotFoundException,
  Inject,
} from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { EncryptionService } from '../common/crypto/encryption.service';
import { AuditService } from '../audit/audit.service';
import { ProviderClientFactory } from './provider-client.factory';
import { AiProviderId, PROVIDER_DESCRIPTORS } from '@modelforge/shared';
import { mapRow, mapRows } from '../database/row-mapper';

export interface CreateConnectionInput {
  provider: AiProviderId;
  name: string;
  apiKey: string;
  baseUrl?: string | null;
  defaultModel?: string | null;
  usageLimit?: number | null;
}

@Injectable()
export class ProvidersService {
  constructor(
    @Inject(EncryptionService) private readonly encryption: EncryptionService,
    private readonly db: DatabaseService,
    private readonly factory: ProviderClientFactory,
    private readonly audit: AuditService,
  ) {}

  listDescriptors() {
    return Object.values(PROVIDER_DESCRIPTORS);
  }

  async listConnections(workspaceId: string) {
    const rows = await this.db.queryMany<Record<string, unknown>>(
      'SELECT * FROM provider_connections WHERE workspace_id = $1 ORDER BY created_at DESC',
      [workspaceId],
    );
    return mapRows(rows);
  }

  async createConnection(workspaceId: string, input: CreateConnectionInput, actor: { userId: string; email: string }) {
    const descriptor = PROVIDER_DESCRIPTORS[input.provider];
    if (!descriptor) throw new BadRequestException(`Unknown provider: ${input.provider}`);
    if (!input.apiKey || input.apiKey.trim().length < 8) {
      throw new BadRequestException('A valid API key is required');
    }

    const enc = this.encryption.encrypt(input.apiKey);
    const row = await this.db.queryOne<Record<string, unknown>>(
      `INSERT INTO provider_connections
        (workspace_id, provider, name, api_key_encrypted, iv, auth_tag, key_masked, base_url, default_model, usage_limit)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *`,
      [
        workspaceId,
        input.provider,
        input.name,
        enc.data,
        enc.iv,
        enc.authTag,
        this.encryption.mask(input.apiKey),
        input.baseUrl ?? null,
        input.defaultModel ?? null,
        input.usageLimit ?? null,
      ],
    );

    await this.audit.record({
      workspaceId,
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: 'PROVIDER_CONNECTION_CREATED',
      resourceType: 'PROVIDER_CONNECTION',
      resourceId: row!.id as string,
      metadata: { provider: input.provider },
    });

    return mapRow(row!);
  }

  async rotateKey(connectionId: string, newApiKey: string, actor: { userId: string; email: string }) {
    const conn = await this.db.queryOne<Record<string, unknown>>(
      'SELECT * FROM provider_connections WHERE id = $1',
      [connectionId],
    );
    if (!conn) throw new NotFoundException('Connection not found');
    const enc = this.encryption.encrypt(newApiKey);
    const updated = await this.db.queryOne<Record<string, unknown>>(
      `UPDATE provider_connections
       SET api_key_encrypted = $1, iv = $2, auth_tag = $3, key_masked = $4, updated_at = now()
       WHERE id = $5 RETURNING *`,
      [enc.data, enc.iv, enc.authTag, this.encryption.mask(newApiKey), connectionId],
    );
    await this.audit.record({
      workspaceId: conn.workspace_id as string,
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: 'SECRET_ROTATED',
      resourceType: 'PROVIDER_CONNECTION',
      resourceId: connectionId,
    });
    return mapRow(updated!);
  }

  async setActive(connectionId: string, isActive: boolean) {
    const updated = await this.db.queryOne<Record<string, unknown>>(
      `UPDATE provider_connections SET is_active = $1, updated_at = now() WHERE id = $2 RETURNING *`,
      [isActive, connectionId],
    );
    return mapRow(updated!);
  }

  async deleteConnection(connectionId: string, actor: { userId: string; email: string }) {
    const conn = await this.db.queryOne<Record<string, unknown>>(
      'SELECT * FROM provider_connections WHERE id = $1',
      [connectionId],
    );
    if (!conn) throw new NotFoundException('Connection not found');
    await this.db.query('DELETE FROM provider_connections WHERE id = $1', [connectionId]);
    await this.audit.record({
      workspaceId: conn.workspace_id as string,
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: 'PROVIDER_CONNECTION_DELETED',
      resourceType: 'PROVIDER_CONNECTION',
      resourceId: connectionId,
    });
    return { success: true };
  }

  async healthCheck(connectionId: string) {
    const conn = await this.db.queryOne<Record<string, unknown>>(
      'SELECT * FROM provider_connections WHERE id = $1',
      [connectionId],
    );
    if (!conn) throw new NotFoundException('Connection not found');
    const apiKey = this.encryption.decrypt({
      data: conn.api_key_encrypted as string,
      iv: conn.iv as string,
      authTag: conn.auth_tag as string,
    });
    const client = this.factory.build(conn.provider as AiProviderId, apiKey, conn.base_url as string | null, conn.default_model as string | null);
    let result = { healthy: false, detail: 'unknown' };
    try {
      result = await client.healthCheck();
    } catch (e) {
      result = { healthy: false, detail: (e as Error).message };
    }
    const status = result.healthy ? 'HEALTHY' : 'UNHEALTHY';
    const updated = await this.db.queryOne<Record<string, unknown>>(
      `UPDATE provider_connections SET last_health_check_at = now(), last_health_status = $1, updated_at = now()
       WHERE id = $2 RETURNING *`,
      [status, connectionId],
    );
    return { ...mapRow(updated!), health: result };
  }

  async listModels(connectionId: string) {
    const conn = await this.db.queryOne<Record<string, unknown>>(
      'SELECT * FROM provider_connections WHERE id = $1',
      [connectionId],
    );
    if (!conn) throw new NotFoundException('Connection not found');
    const apiKey = this.encryption.decrypt({
      data: conn.api_key_encrypted as string,
      iv: conn.iv as string,
      authTag: conn.auth_tag as string,
    });
    const client = this.factory.build(conn.provider as AiProviderId, apiKey, conn.base_url as string | null, conn.default_model as string | null);
    return client.listModels();
  }

  /** Returns a ready-to-use client for the given connection row, or null. */
  getClient(connection: { provider: string; api_key_encrypted: string; iv: string; auth_tag: string; base_url: string | null; default_model: string | null }) {
    const apiKey = this.encryption.decrypt({
      data: connection.api_key_encrypted,
      iv: connection.iv,
      authTag: connection.auth_tag,
    });
    return this.factory.build(connection.provider as AiProviderId, apiKey, connection.base_url, connection.default_model);
  }
}

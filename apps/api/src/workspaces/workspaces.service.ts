import {
  Injectable,
  BadRequestException,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { AuditService } from '../audit/audit.service';
import { Role, roleAtLeast } from '@modelforge/shared';
import { mapRow, mapRows } from '../database/row-mapper';

@Injectable()
export class WorkspacesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  async listForUser(userId: string) {
    const rows = await this.db.queryMany<Record<string, unknown>>(
      `SELECT w.id, w.name, w.slug, w.description, w.organization_id, o.name AS organization_name,
              m.role, w.created_at, w.updated_at
       FROM workspace_members m
       JOIN workspaces w ON w.id = m.workspace_id
       JOIN organizations o ON o.id = w.organization_id
       WHERE m.user_id = $1
       ORDER BY m.created_at DESC`,
      [userId],
    );
    return mapRows(rows).map((r) => ({
      ...r,
      role: r.role as Role,
    }));
  }

  async get(workspaceId: string, user: { userId: string; role: string }) {
    const row = await this.db.queryOne<Record<string, unknown>>(
      `SELECT w.*, o.name AS organization_name, o.slug AS organization_slug
       FROM workspaces w JOIN organizations o ON o.id = w.organization_id
       WHERE w.id = $1`,
      [workspaceId],
    );
    if (!row) throw new NotFoundException('Workspace not found');
    this.assertMember(workspaceId, user.userId);
    const members = await this.db.queryMany<Record<string, unknown>>(
      'SELECT * FROM workspace_members WHERE workspace_id = $1',
      [workspaceId],
    );
    return { ...mapRow(row), members: mapRows(members) };
  }

  async create(
    orgId: string,
    data: { name: string; description?: string },
    user: { userId: string; email: string; role: string },
  ) {
    const org = await this.db.queryOne<{ id: string }>(
      'SELECT id FROM organizations WHERE id = $1',
      [orgId],
    );
    if (!org) throw new NotFoundException('Organization not found');
    if (user.role !== 'OWNER') {
      throw new ForbiddenException('Only owners can create workspaces');
    }
    const slug = this.slugify(data.name);
    const ws = await this.db.queryOne<Record<string, unknown>>(
      'INSERT INTO workspaces (organization_id, name, slug, description) VALUES ($1, $2, $3, $4) RETURNING *',
      [orgId, data.name, slug, data.description ?? ''],
    );
    await this.db.query(
      `INSERT INTO workspace_members (workspace_id, user_id, role, email, display_name)
       VALUES ($1, $2, 'OWNER', $3, $4)`,
      [ws!.id, user.userId, user.email, user.userId],
    );
    await this.audit.record({
      workspaceId: ws!.id as string,
      actorUserId: user.userId,
      actorEmail: user.email,
      action: 'WORKSPACE_CREATED',
      resourceType: 'WORKSPACE',
      resourceId: ws!.id as string,
    });
    return mapRow(ws!);
  }

  async addMember(
    workspaceId: string,
    data: { email: string; role: Role },
    actor: { userId: string; email: string; role: string },
  ) {
    const ws = await this.db.queryOne<Record<string, unknown>>(
      'SELECT id FROM workspaces WHERE id = $1',
      [workspaceId],
    );
    if (!ws) throw new NotFoundException('Workspace not found');
    this.assertMember(workspaceId, actor.userId);
    if (!roleAtLeast(actor.role as Role, 'ADMIN')) {
      throw new ForbiddenException('Only admins/owners can add members');
    }
    const target = await this.db.queryOne<Record<string, unknown>>(
      'SELECT * FROM users WHERE email = $1',
      [data.email],
    );
    if (!target) throw new BadRequestException('No user found with that email');

    const existing = await this.db.queryOne<Record<string, unknown>>(
      'SELECT * FROM workspace_members WHERE workspace_id = $1 AND user_id = $2',
      [workspaceId, target.id],
    );
    if (existing) {
      if (existing.role === 'OWNER') throw new BadRequestException('Cannot change owner role');
      const updated = await this.db.queryOne<Record<string, unknown>>(
        `UPDATE workspace_members SET role = $1, display_name = $2, updated_at = now()
         WHERE id = $3 RETURNING *`,
        [data.role, target.display_name, existing.id],
      );
      return mapRow(updated!);
    }
    const member = await this.db.queryOne<Record<string, unknown>>(
      `INSERT INTO workspace_members (workspace_id, user_id, role, email, display_name)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [workspaceId, target.id, data.role, target.email, target.display_name],
    );
    await this.audit.record({
      workspaceId,
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: 'MEMBER_ADDED',
      resourceType: 'WORKSPACE_MEMBER',
      resourceId: member!.id as string,
      metadata: { email: target.email, role: data.role },
    });
    return mapRow(member!);
  }

  async updateMemberRole(
    workspaceId: string,
    memberId: string,
    role: Role,
    actor: { userId: string; email: string; role: string },
  ) {
    const ws = await this.db.queryOne<Record<string, unknown>>(
      'SELECT id FROM workspaces WHERE id = $1',
      [workspaceId],
    );
    if (!ws) throw new NotFoundException('Workspace not found');
    this.assertMember(workspaceId, actor.userId);
    if (!roleAtLeast(actor.role as Role, 'ADMIN')) {
      throw new ForbiddenException('Only admins/owners can change roles');
    }
    const member = await this.db.queryOne<Record<string, unknown>>(
      'SELECT * FROM workspace_members WHERE id = $1',
      [memberId],
    );
    if (!member) throw new NotFoundException('Member not found');
    if (member.role === 'OWNER') throw new BadRequestException('Cannot change owner role');
    const updated = await this.db.queryOne<Record<string, unknown>>(
      `UPDATE workspace_members SET role = $1, updated_at = now() WHERE id = $2 RETURNING *`,
      [role, memberId],
    );
    await this.audit.record({
      workspaceId,
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: 'MEMBER_ROLE_CHANGED',
      resourceType: 'WORKSPACE_MEMBER',
      resourceId: memberId,
      metadata: { newRole: role },
    });
    return mapRow(updated!);
  }

  async removeMember(
    workspaceId: string,
    memberId: string,
    actor: { userId: string; email: string; role: string },
  ) {
    const ws = await this.db.queryOne<Record<string, unknown>>(
      'SELECT id FROM workspaces WHERE id = $1',
      [workspaceId],
    );
    if (!ws) throw new NotFoundException('Workspace not found');
    this.assertMember(workspaceId, actor.userId);
    if (!roleAtLeast(actor.role as Role, 'ADMIN')) {
      throw new ForbiddenException('Only admins/owners can remove members');
    }
    const member = await this.db.queryOne<Record<string, unknown>>(
      'SELECT * FROM workspace_members WHERE id = $1',
      [memberId],
    );
    if (!member) throw new NotFoundException('Member not found');
    if (member.role === 'OWNER') throw new BadRequestException('Cannot remove the owner');
    await this.db.query('DELETE FROM workspace_members WHERE id = $1', [memberId]);
    await this.audit.record({
      workspaceId,
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: 'MEMBER_REMOVED',
      resourceType: 'WORKSPACE_MEMBER',
      resourceId: memberId,
      metadata: { email: member.email },
    });
    return { success: true };
  }

  async requireMembership(workspaceId: string, userId: string): Promise<Role> {
    const membership = await this.db.queryOne<Record<string, unknown>>(
      'SELECT role FROM workspace_members WHERE workspace_id = $1 AND user_id = $2',
      [workspaceId, userId],
    );
    if (!membership) throw new ForbiddenException('You are not a member of this workspace');
    return membership.role as Role;
  }

  private async assertMember(workspaceId: string, userId: string) {
    const membership = await this.db.queryOne<{ id: string }>(
      'SELECT id FROM workspace_members WHERE workspace_id = $1 AND user_id = $2',
      [workspaceId, userId],
    );
    if (!membership) throw new ForbiddenException('You are not a member of this workspace');
  }

  private slugify(s: string): string {
    return s
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'workspace';
  }
}

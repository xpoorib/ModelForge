import {
  Injectable,
  UnauthorizedException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcryptjs';
import { createHash, randomBytes } from 'crypto';
import { DatabaseService } from '../database/database.service';
import { AuditService } from '../audit/audit.service';
import { z } from 'zod';
import { mapRow, mapRows } from '../database/row-mapper';

export interface RegisterInput {
  email: string;
  password: string;
  displayName: string;
  organizationName?: string;
}

export interface LoginInput {
  email: string;
  password: string;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly db: DatabaseService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly audit: AuditService,
  ) {}

  async register(input: RegisterInput) {
    const parsed = z
      .object({
        email: z.string().email(),
        password: z.string().min(this.config.get<number>('PASSWORD_MIN_LENGTH') || 8),
        displayName: z.string().min(1).max(100),
        organizationName: z.string().min(1).max(100).optional(),
      })
      .safeParse(input);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues.map((i) => i.message).join('; '));
    }
    const { email, password, displayName, organizationName } = parsed.data;

    const existing = await this.db.queryOne<{ id: string }>(
      'SELECT id FROM users WHERE email = $1',
      [email],
    );
    if (existing) throw new ConflictException('A user with this email already exists');

    const passwordHash = await bcrypt.hash(password, this.config.get<number>('BCRYPT_ROUNDS') || 12);
    const orgName = organizationName || `${displayName}'s Organization`;
    const orgSlug = this.slugify(orgName);
    const wsSlug = this.slugify(`${displayName} workspace`);

    return this.db.transaction(async (client) => {
      const userRes = await client.query(
        `INSERT INTO users (email, password_hash, display_name, is_email_verified)
         VALUES ($1, $2, $3, FALSE) RETURNING id, email`,
        [email, passwordHash, displayName],
      );
      const user = userRes.rows[0];

      const orgRes = await client.query(
        'INSERT INTO organizations (name, slug, creator_id) VALUES ($1, $2, $3) RETURNING id',
        [orgName, orgSlug, user.id],
      );
      const orgId = orgRes.rows[0].id;

      const wsRes = await client.query(
        'INSERT INTO workspaces (organization_id, name, slug) VALUES ($1, $2, $3) RETURNING id',
        [orgId, 'Main Workspace', wsSlug],
      );
      const workspaceId = wsRes.rows[0].id;

      await client.query(
        `INSERT INTO workspace_members (workspace_id, user_id, role, email, display_name)
         VALUES ($1, $2, 'OWNER', $3, $4)`,
        [workspaceId, user.id, user.email, user.display_name],
      );

      await this.audit.record({
        workspaceId,
        actorUserId: user.id,
        actorEmail: user.email,
        action: 'USER_REGISTERED',
        resourceType: 'USER',
        resourceId: user.id,
      });

      return this.issueSession(user, workspaceId, 'OWNER', null);
    });
  }

  async login(input: LoginInput) {
    const { email, password } = input;
    const user = await this.db.queryOne<Record<string, unknown>>(
      'SELECT * FROM users WHERE email = $1',
      [email],
    );
    if (!user || user.status !== 'ACTIVE') {
      throw new UnauthorizedException('Invalid email or password');
    }
    const ok = await bcrypt.compare(password, user.password_hash as string);
    if (!ok) throw new UnauthorizedException('Invalid email or password');

    await this.db.query('UPDATE users SET last_login_at = now() WHERE id = $1', [user.id]);

    const membership = await this.db.queryOne<Record<string, unknown>>(
      `SELECT m.id AS membership_id, m.role, m.workspace_id
       FROM workspace_members m WHERE m.user_id = $1 AND m.role = 'OWNER' LIMIT 1`,
      [user.id],
    );
    const workspaceId = (membership?.workspace_id as string) ?? '';
    const membershipId = (membership?.membership_id as string) ?? null;
    const role = (membership?.role as string) ?? 'VIEWER';

    await this.audit.record({
      workspaceId,
      actorUserId: user.id as string,
      actorEmail: user.email as string,
      action: 'USER_LOGIN',
      resourceType: 'USER',
      resourceId: user.id as string,
    });

    return this.issueSession(user, workspaceId, role, membershipId);
  }

  async refresh(refreshToken: string) {
    const payload = await this.jwt.verifyAsync(refreshToken);
    const session = await this.db.queryOne<Record<string, unknown>>(
      'SELECT * FROM sessions WHERE refresh_token_hash = $1 AND revoked = FALSE',
      [this.hashToken(refreshToken)],
    );
    if (!session || new Date(session.expires_at as string) < new Date()) {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }
    const userId = session.user_id as string;
    const user = await this.db.queryOne<Record<string, unknown>>(
      'SELECT * FROM users WHERE id = $1',
      [userId],
    );
    if (!user || user.status !== 'ACTIVE') {
      throw new UnauthorizedException('User is not active');
    }
    // Rotate the refresh token.
    await this.db.query('UPDATE sessions SET revoked = TRUE WHERE id = $1', [session.id]);

    const membership = await this.db.queryOne<Record<string, unknown>>(
      `SELECT m.id AS membership_id, m.role, m.workspace_id
       FROM workspace_members m WHERE m.user_id = $1 AND m.role = 'OWNER' LIMIT 1`,
      [userId],
    );
    return this.issueSession(
      user,
      (membership?.workspace_id as string) ?? '',
      (membership?.role as string) ?? 'VIEWER',
      (membership?.membership_id as string) ?? null,
    );
  }

  async logout(refreshToken: string, userId: string) {
    await this.db.query(
      'UPDATE sessions SET revoked = TRUE WHERE refresh_token_hash = $1 AND user_id = $2 AND revoked = FALSE',
      [this.hashToken(refreshToken), userId],
    );
  }

  async requestPasswordReset(email: string, ip?: string) {
    const user = await this.db.queryOne<Record<string, unknown>>(
      'SELECT * FROM users WHERE email = $1',
      [email],
    );
    if (!user) return { sent: true };

    const token = randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 1000 * 60 * 30);
    await this.db.query(
      'INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES ($1, $2, $3)',
      [user.id, this.hashToken(token), expiresAt],
    );

    await this.audit.record({
      actorUserId: user.id as string,
      actorEmail: user.email as string,
      action: 'PASSWORD_RESET_REQUESTED',
      resourceType: 'USER',
      resourceId: user.id as string,
      ipAddress: ip ?? null,
    });

    return { sent: true, resetToken: token, expiresAt };
  }

  async resetPassword(token: string, newPassword: string, ip?: string) {
    const record = await this.db.queryOne<Record<string, unknown>>(
      'SELECT * FROM password_resets WHERE token_hash = $1',
      [this.hashToken(token)],
    );
    if (!record || record.used || new Date(record.expires_at as string) < new Date()) {
      throw new BadRequestException('Invalid or expired reset token');
    }
    const userId = record.user_id as string;
    const user = await this.db.queryOne<Record<string, unknown>>(
      'SELECT * FROM users WHERE id = $1',
      [userId],
    );
    if (!user) throw new BadRequestException('User not found');

    const passwordHash = await bcrypt.hash(newPassword, this.config.get<number>('BCRYPT_ROUNDS') || 12);
    await this.db.transaction(async (client) => {
      await client.query('UPDATE users SET password_hash = $1, updated_at = now() WHERE id = $2', [passwordHash, userId]);
      await client.query('UPDATE password_resets SET used = TRUE WHERE id = $1', [record.id]);
      await client.query('UPDATE sessions SET revoked = TRUE WHERE user_id = $1', [userId]);
    });

    await this.audit.record({
      actorUserId: userId,
      actorEmail: user.email as string,
      action: 'PASSWORD_RESET_COMPLETED',
      resourceType: 'USER',
      resourceId: userId,
      ipAddress: ip ?? null,
    });

    return { success: true };
  }

  async getProfile(userId: string) {
    const user = await this.db.queryOne<Record<string, unknown>>(
      `SELECT id, email, display_name, avatar_url, is_email_verified, status, last_login_at, created_at, updated_at
       FROM users WHERE id = $1`,
      [userId],
    );
    if (!user) throw new UnauthorizedException('User not found');
    return mapRow(user);
  }

  async updateProfile(userId: string, data: { displayName?: string; avatarUrl?: string | null }) {
    const user = await this.db.queryOne<Record<string, unknown>>(
      `SELECT id, email, display_name, avatar_url, is_email_verified, status, created_at, updated_at
       FROM users WHERE id = $1`,
      [userId],
    );
    if (!user) throw new UnauthorizedException('User not found');
    await this.db.query(
      `UPDATE users SET display_name = COALESCE($1, display_name), avatar_url = COALESCE($2, avatar_url), updated_at = now() WHERE id = $3`,
      [data.displayName ?? null, data.avatarUrl, userId],
    );
    return this.getProfile(userId);
  }

  private async issueSession(
    user: Record<string, unknown>,
    workspaceId: string,
    role: string,
    membershipId: string | null,
  ) {
    const accessToken = await this.jwt.signAsync(
      {
        sub: user.id,
        email: user.email,
        role,
        workspaceId,
        membershipId,
        type: 'access',
      },
      { expiresIn: this.config.get<string>('JWT_ACCESS_TTL') || '15m' },
    );
    const refreshToken = randomBytes(48).toString('hex');
    await this.db.query(
      'INSERT INTO sessions (user_id, refresh_token_hash, expires_at) VALUES ($1, $2, $3)',
      [user.id, this.hashToken(refreshToken), new Date(Date.now() + 1000 * 60 * 60 * 24 * 30)],
    );
    return {
      accessToken,
      refreshToken,
      tokenType: 'Bearer',
      expiresIn: 900,
      user: { id: user.id, email: user.email },
    };
  }

  private hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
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

/**
 * Seeds the database with demo users and a demo workspace.
 * Usage: npm run db:seed
 */
import * as bcrypt from 'bcryptjs';
import { Pool } from 'pg';

async function main() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL is not set');
  const pool = new Pool({ connectionString });
  const passwordHash = await bcrypt.hash('password123', 12);

  const ensureUser = async (email: string, displayName: string) => {
    const existing = await pool.query('SELECT id FROM users WHERE email = $1', [email]);
    if (existing.rowCount) return existing.rows[0].id as string;
    const res = await pool.query(
      `INSERT INTO users (email, password_hash, display_name, is_email_verified) VALUES ($1, $2, $3, TRUE) RETURNING id`,
      [email, passwordHash, displayName],
    );
    return res.rows[0].id;
  };

  const adminId = await ensureUser('admin@modelforge.dev', 'Admin User');
  const dsId = await ensureUser('ds@modelforge.dev', 'Data Scientist');

  let org = await pool.query('SELECT id FROM organizations WHERE slug = $1', ['modelforge-demo']);
  let orgId: string;
  if (org.rowCount) {
    orgId = org.rows[0].id as string;
  } else {
    const res = await pool.query(
      'INSERT INTO organizations (name, slug, creator_id) VALUES ($1, $2, $3) RETURNING id',
      ['ModelForge Demo', 'modelforge-demo', adminId],
    );
    orgId = res.rows[0].id;
  }

  let ws = await pool.query('SELECT id FROM workspaces WHERE slug = $1', ['demo']);
  let wsId: string;
  if (ws.rowCount) {
    wsId = ws.rows[0].id as string;
  } else {
    const res = await pool.query(
      'INSERT INTO workspaces (organization_id, name, slug, description) VALUES ($1, $2, $3, $4) RETURNING id',
      [orgId, 'Demo Workspace', 'demo', 'Seeded demo workspace for evaluation'],
    );
    wsId = res.rows[0].id;
  }

  const ensureMember = async (userId: string, role: string, email: string, displayName: string) => {
    await pool.query(
      `INSERT INTO workspace_members (workspace_id, user_id, role, email, display_name)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (workspace_id, user_id) DO UPDATE SET role = EXCLUDED.role`,
      [wsId, userId, role, email, displayName],
    );
  };
  await ensureMember(adminId, 'OWNER', 'admin@modelforge.dev', 'Admin User');
  await ensureMember(dsId, 'DATA_SCIENTIST', 'ds@modelforge.dev', 'Data Scientist');

  console.log('Seed complete.');
  console.log('  admin@modelforge.dev / password123 (OWNER)');
  console.log('  ds@modelforge.dev / password123 (DATA_SCIENTIST)');
  await pool.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

/**
 * Runs the raw SQL schema migration against the configured database.
 * Usage: npm run db:migrate
 */
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';
import { Pool } from 'pg';

async function main() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL is not set');
  }
  const pool = new Pool({ connectionString });

  // Locate schema.sql relative to this file (works for ts-node and compiled).
  const candidates = [
    join(__dirname, 'schema.sql'),
    join(__dirname, '..', '..', 'prisma', 'schema.sql'),
    join(process.cwd(), 'src', 'database', 'schema.sql'),
  ];
  const schemaPath = candidates.find((p) => existsSync(p));
  if (!schemaPath) {
    throw new Error('Could not locate schema.sql');
  }
  const schema = readFileSync(schemaPath, 'utf8');

  try {
    const client = await pool.connect();
    await client.query(schema);
    console.log('Schema migration applied successfully.');
  } finally {
    await pool.end();
  }
}

main().catch((e) => {
  console.error('Migration failed:', e);
  process.exit(1);
});

import { Injectable, OnModuleInit, OnModuleDestroy, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Pool, PoolClient, QueryResult, QueryResultRow } from 'pg';

/**
 * Thin PostgreSQL data-access layer built on `pg`.
 *
 * Exposes a small, typed surface (`query`, `transaction`, helpers) used by the
 * repository/service layer. This replaces the Prisma client at runtime while
 * keeping the Prisma schema (prisma/schema.prisma) as the authoritative data
 * model documentation.
 */
@Injectable()
export class DatabaseService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DatabaseService.name);
  private pool!: Pool;

  constructor(private readonly config: ConfigService) {}

  onModuleInit() {
    this.pool = new Pool({
      connectionString: this.config.get<string>('DATABASE_URL'),
      max: 20,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 10000,
    });
    this.pool.on('error', (err) => this.logger.error('Unexpected pg pool error', err));
  }

  async onModuleDestroy() {
    await this.pool?.end();
  }

  /** Run a parameterized query. Returns rows and the command tag. */
  async query<R extends QueryResultRow = QueryResultRow>(
    sql: string,
    params?: unknown[],
  ): Promise<QueryResult<R>> {
    return this.pool.query<R>(sql, params as never[]);
  }

  /** Query returning a single row (or null). */
  async queryOne<R extends QueryResultRow = QueryResultRow>(
    sql: string,
    params?: unknown[],
  ): Promise<R | null> {
    const res = await this.pool.query<R>(sql, params as never[]);
    return res.rows[0] ?? null;
  }

  /** Query returning rows. */
  async queryMany<R extends QueryResultRow = QueryResultRow>(
    sql: string,
    params?: unknown[],
  ): Promise<R[]> {
    const res = await this.pool.query<R>(sql, params as never[]);
    return res.rows;
  }

  /** Query returning the first column of the first row (e.g. an id or count). */
  async queryScalar<T = string>(sql: string, params?: unknown[]): Promise<T | null> {
    const row = await this.queryOne<Record<string, T>>(sql, params);
    if (!row) return null;
    const keys = Object.keys(row);
    return keys.length ? row[keys[0]] : null;
  }

  /**
   * Run a callback inside a transaction. The client is passed to the callback;
   * all queries inside must use that client. Commits on success, rolls back on
   * any thrown error.
   */
  async transaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  /** Pings the database (used by the health controller). */
  async ping(): Promise<boolean> {
    try {
      const res = await this.pool.query('SELECT 1');
      return res.rows.length === 1;
    } catch {
      return false;
    }
  }

  get poolRef(): Pool {
    return this.pool;
  }
}

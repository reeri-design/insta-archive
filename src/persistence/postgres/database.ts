/**
 * Postgres access for the repositories, behind one small interface that both
 * the `pg` driver (hosted databases, DATABASE_URL) and PGlite (an in-process
 * Postgres the tests use) can provide.
 *
 * Queries use positional parameters ($1, $2, …). A transaction gets its own
 * connection; everything inside it goes through the PgQueryable it is given.
 */
import pg from "pg";
import { POSTGRES_MIGRATIONS } from "./migrations.ts";

export type PgResult<T> = { rows: T[]; rowCount: number };

export interface PgQueryable {
  query<T = Record<string, unknown>>(text: string, params?: readonly unknown[]): Promise<PgResult<T>>;
}

export interface PgDatabase extends PgQueryable {
  /** Runs `work` on one connection inside BEGIN … COMMIT (ROLLBACK if it throws). */
  transaction<T>(work: (tx: PgQueryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

/** A pooled connection to DATABASE_URL (or any connection string). */
export function postgresDatabase(connectionString: string, options: { max?: number } = {}): PgDatabase {
  const pool = new pg.Pool({ connectionString, max: options.max ?? 5 });
  const wrap = (client: pg.Pool | pg.PoolClient): PgQueryable => ({
    async query<T>(text: string, params: readonly unknown[] = []) {
      const result = await client.query(text, params as unknown[]);
      return { rows: result.rows as T[], rowCount: result.rowCount ?? 0 };
    },
  });
  return {
    ...wrap(pool),
    async transaction<T>(work: (tx: PgQueryable) => Promise<T>): Promise<T> {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const result = await work(wrap(client));
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}

/** The shape of PGlite's API that pgliteDatabase needs (kept structural, so app code never imports PGlite). */
export type PGliteLike = {
  query<T>(text: string, params?: unknown[]): Promise<{ rows: T[]; affectedRows?: number }>;
  exec(text: string): Promise<unknown>;
  transaction<T>(work: (tx: { query<R>(text: string, params?: unknown[]): Promise<{ rows: R[]; affectedRows?: number }> }) => Promise<T>): Promise<T>;
  close(): Promise<void>;
};

/** A PGlite instance as a PgDatabase (tests). */
export function pgliteDatabase(db: PGliteLike): PgDatabase {
  const run = async <T>(q: { query<R>(text: string, params?: unknown[]): Promise<{ rows: R[]; affectedRows?: number }> }, text: string, params: readonly unknown[] = []) => {
    const result = await q.query<T>(text, params as unknown[]);
    return { rows: result.rows, rowCount: result.affectedRows ?? result.rows.length };
  };
  return {
    query: (text, params) => run(db, text, params),
    transaction: (work) => db.transaction((tx) => work({ query: (text, params) => run(tx, text, params) })),
    close: () => db.close(),
  };
}

/**
 * Brings the schema up to date. Several instances may start at once
 * (serverless), so the migrations run under an advisory lock, one at a time,
 * each in its own transaction.
 */
export async function migratePostgres(db: PgDatabase): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.query("SELECT pg_advisory_xact_lock(727274)"); // released at COMMIT
    await tx.query("CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)");
    const { rows } = await tx.query<{ version: number | null }>("SELECT max(version) AS version FROM schema_migrations");
    const current = rows[0]?.version ?? 0;
    if (current > POSTGRES_MIGRATIONS.length) {
      throw new Error(`Database schema version ${current} is newer than this code (${POSTGRES_MIGRATIONS.length})`);
    }
    for (let version = current + 1; version <= POSTGRES_MIGRATIONS.length; version++) {
      for (const statement of splitStatements(POSTGRES_MIGRATIONS[version - 1]!)) await tx.query(statement);
      await tx.query("INSERT INTO schema_migrations (version, applied_at) VALUES ($1, $2)", [version, new Date().toISOString()]);
    }
  });
}

/** Splits a migration into statements on ";" at line ends, keeping $$-quoted function bodies whole. */
export function splitStatements(sql: string): string[] {
  const statements: string[] = [];
  let current = "";
  let inDollar = false;
  for (const line of sql.split("\n")) {
    if ((line.match(/\$\$/g)?.length ?? 0) % 2 === 1) inDollar = !inDollar;
    current += `${line}\n`;
    if (!inDollar && /;\s*$/.test(line)) {
      const statement = current.replace(/^\s*--.*$/gm, "").trim();
      if (statement) statements.push(statement);
      current = "";
    }
  }
  if (current.replace(/^\s*--.*$/gm, "").trim()) statements.push(current.trim());
  return statements;
}

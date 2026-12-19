/**
 * Tests that should hold on every database open one here. TEST_DATABASE picks
 * it: "sqlite" (default, in memory) or "postgres" (PGlite, a real Postgres in
 * this process; one per test file, emptied before each test). `npm test` runs
 * the shared tests on both.
 */
import type { DatabaseSync } from "node:sqlite";
import type { AccountRepository } from "../accounts/account-repository.ts";
import type { ArchiveRepository } from "./archive-repository.ts";
import { migratePostgres, pgliteDatabase, type PgDatabase } from "./postgres/database.ts";
import { PostgresAccountRepository } from "./postgres/postgres-account-repository.ts";
import { PostgresArchiveRepository } from "./postgres/postgres-archive-repository.ts";
import { openDatabase } from "./sqlite/database.ts";
import { SqliteAccountRepository } from "./sqlite/sqlite-account-repository.ts";
import { SqliteArchiveRepository } from "./sqlite/sqlite-archive-repository.ts";

export const TEST_DATABASE: "sqlite" | "postgres" = process.env.TEST_DATABASE === "postgres" ? "postgres" : "sqlite";
export const ON_POSTGRES = TEST_DATABASE === "postgres";

export type TestDatabase = {
  archive: ArchiveRepository;
  accounts: AccountRepository;
  /** Rows of a query written to run on both (plain SQL; CAST(… AS INTEGER) for counts). */
  rows<T = Record<string, unknown>>(sql: string): Promise<T[]>;
  /** Runs one statement with "?" parameters (rewritten to $1, $2, … on Postgres). */
  run(sql: string, ...params: unknown[]): Promise<void>;
  /** Only on SQLite: the connection, for tests about SQLite itself. */
  sqlite?: DatabaseSync;
};

let pg: PgDatabase | undefined;

export async function openTestDatabase(): Promise<TestDatabase> {
  if (!ON_POSTGRES) {
    const db = openDatabase(":memory:");
    return {
      archive: new SqliteArchiveRepository(db),
      accounts: new SqliteAccountRepository(db),
      rows: async <T>(sql: string) => db.prepare(sql).all() as T[],
      run: async (sql: string, ...params: unknown[]) => {
        db.prepare(sql).run(...(params as never[]));
      },
      sqlite: db,
    };
  }
  if (!pg) {
    const { PGlite } = await import("@electric-sql/pglite");
    pg = pgliteDatabase(new PGlite());
  }
  await pg.query("DROP SCHEMA public CASCADE");
  await pg.query("CREATE SCHEMA public");
  await migratePostgres(pg);
  const db = pg;
  return {
    archive: new PostgresArchiveRepository(db),
    accounts: new PostgresAccountRepository(db),
    rows: async <T>(sql: string) => (await db.query<T>(sql)).rows,
    run: async (sql: string, ...params: unknown[]) => {
      let n = 0;
      await db.query(sql.replace(/\?/g, () => `$${++n}`), params);
    },
  };
}

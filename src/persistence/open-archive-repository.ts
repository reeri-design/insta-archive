/**
 * The archive repository for a command-line tool, chosen as the app chooses
 * (src/app/archive-server.ts): a SQLite file given with --database; else
 * Postgres when DATABASE_URL is set; else the SQLite file at DATABASE_PATH.
 * Call close() when done.
 */
import { resolve } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type { ArchiveRepository } from "./archive-repository.ts";
import { migratePostgres, postgresDatabase, type PgDatabase } from "./postgres/database.ts";
import { PostgresArchiveRepository } from "./postgres/postgres-archive-repository.ts";
import { postgresUrlFromEnv } from "./postgres/postgres-from-env.ts";
import { databasePathFromEnv, openDatabase } from "./sqlite/database.ts";
import { SqliteArchiveRepository } from "./sqlite/sqlite-archive-repository.ts";

export type OpenedArchive = {
  repository: ArchiveRepository;
  /** For messages, e.g. "Postgres (DATABASE_URL)" or the SQLite path. */
  description: string;
  /** Rows of a read-only query with no parameters, on whichever database this is. */
  rows<T>(sql: { sqlite: string; postgres: string }): Promise<T[]>;
  close(): Promise<void>;
};

export async function openArchiveRepository(options: { databasePath?: string } = {}): Promise<OpenedArchive> {
  const url = options.databasePath ? undefined : postgresUrlFromEnv();
  if (url) {
    const pg: PgDatabase = postgresDatabase(url, { max: 4 });
    await migratePostgres(pg);
    return {
      repository: new PostgresArchiveRepository(pg),
      description: "Postgres (DATABASE_URL)",
      rows: async <T>(sql: { postgres: string }) => (await pg.query<T>(sql.postgres)).rows,
      close: () => pg.close(),
    };
  }
  const path = options.databasePath ? resolve(options.databasePath) : databasePathFromEnv();
  const db: DatabaseSync = openDatabase(path);
  return {
    repository: new SqliteArchiveRepository(db),
    description: path,
    rows: async <T>(sql: { sqlite: string }) => db.prepare(sql.sqlite).all() as T[],
    close: async () => db.close(),
  };
}

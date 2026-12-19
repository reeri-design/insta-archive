/**
 * Which database the app uses: Postgres when DATABASE_URL is set (hosted),
 * otherwise the SQLite file (DATABASE_PATH). The demo archive is a local
 * preview and always stays on SQLite.
 *
 * One pool per process, kept on globalThis so development reloads reuse it.
 * The schema is brought up to date before the first query.
 */
import { dataSourceFromEnv } from "../../config/data-source.ts";
import { migratePostgres, postgresDatabase, type PgDatabase } from "./database.ts";

type Env = Readonly<Record<string, string | undefined>>;

/** DATABASE_URL, when the app should use Postgres. */
export function postgresUrlFromEnv(env: Env = process.env): string | undefined {
  if (dataSourceFromEnv(env) === "demo") return undefined;
  return env.DATABASE_URL?.trim() || undefined;
}

const cache = globalThis as typeof globalThis & { archivePostgres?: PgDatabase };

/** The process's Postgres pool for DATABASE_URL, migrated on first use. */
export function sharedPostgres(env: Env = process.env): PgDatabase {
  const url = postgresUrlFromEnv(env);
  if (!url) throw new Error("DATABASE_URL is not set");
  cache.archivePostgres ??= migrateOnFirstUse(postgresDatabase(url));
  return cache.archivePostgres;
}

/** Wraps a database so the first query (from any caller) waits for migratePostgres. */
export function migrateOnFirstUse(db: PgDatabase): PgDatabase {
  let ready: Promise<void> | undefined;
  const migrated = () => {
    ready ??= migratePostgres(db).catch((error: unknown) => {
      ready = undefined; // try again on the next query
      throw error;
    });
    return ready;
  };
  return {
    async query(text, params) {
      await migrated();
      return db.query(text, params);
    },
    async transaction(work) {
      await migrated();
      return db.transaction(work);
    },
    close: () => db.close(),
  };
}

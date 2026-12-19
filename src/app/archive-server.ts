/**
 * Server-side wiring for the web app: the selected archive's repositories
 * (archive and accounts) and media storage. Postgres when DATABASE_URL is set
 * (hosted; see postgres-from-env.ts), otherwise the SQLite file of the
 * personal archive (DATABASE_PATH) or, with ARCHIVE_DATA_SOURCE=demo, the demo
 * one (see src/config/data-source.ts). Import only from server code (pages,
 * route handlers, server actions).
 */
import type { DatabaseSync } from "node:sqlite";
import { resolveMediaLinks } from "../archive-view/media-links.ts";
import { mediaStorageFromEnv } from "../media/media-storage-from-env.ts";
import type { MediaStorage } from "../media/media-storage.ts";
import type { AccountRepository } from "../accounts/account-repository.ts";
import type { ArchiveRepository } from "../persistence/archive-repository.ts";
import { PostgresAccountRepository } from "../persistence/postgres/postgres-account-repository.ts";
import { PostgresArchiveRepository } from "../persistence/postgres/postgres-archive-repository.ts";
import { postgresUrlFromEnv, sharedPostgres } from "../persistence/postgres/postgres-from-env.ts";
import { databasePathFromEnv, openDatabase } from "../persistence/sqlite/database.ts";
import { SqliteAccountRepository } from "../persistence/sqlite/sqlite-account-repository.ts";
import { SqliteArchiveRepository } from "../persistence/sqlite/sqlite-archive-repository.ts";

// Only the database connection is kept on globalThis, so development reloads
// reuse one connection. The repository and storage objects are module-scoped:
// a reload re-creates them from the current code. (Caching them on globalThis
// kept instances of an older class alive, without methods added since.)
const cache = globalThis as typeof globalThis & { archiveDatabase?: DatabaseSync };
let repository: ArchiveRepository | undefined;
let accounts: AccountRepository | undefined;
let storage: MediaStorage | undefined;

/** The SQLite connection (when not on Postgres), shared by the archive and accounts. */
function sqliteDatabase(): DatabaseSync {
  cache.archiveDatabase ??= openDatabase(databasePathFromEnv());
  return cache.archiveDatabase;
}

export function archiveRepository(): ArchiveRepository {
  repository ??= postgresUrlFromEnv() ? new PostgresArchiveRepository(sharedPostgres()) : new SqliteArchiveRepository(sqliteDatabase());
  return repository;
}

export function accountRepository(): AccountRepository {
  accounts ??= postgresUrlFromEnv() ? new PostgresAccountRepository(sharedPostgres()) : new SqliteAccountRepository(sqliteDatabase());
  return accounts;
}

export function mediaStorage(): MediaStorage {
  storage ??= mediaStorageFromEnv();
  return storage;
}

/**
 * Cards and item details as the browser may see them: with cloud storage,
 * media links go straight to signed files (no request per file through the
 * app); storage keys are removed either way (see media-links.ts).
 */
export function withMediaLinks<T>(value: T): T {
  const store = mediaStorage();
  return resolveMediaLinks(value, store.signedUrl ? (key) => store.signedUrl!(key) : undefined);
}

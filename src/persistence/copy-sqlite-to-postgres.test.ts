import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { Accounts } from "../accounts/accounts.ts";
import { MAIN_ARCHIVE_SOURCES } from "../domain/archive-scope.ts";
import type { UserId } from "../domain/archive-item.ts";
import { ingestInstagramExport } from "../ingestion/instagram/ingest-export.ts";
import { readExportDirectory } from "../ingestion/instagram/read-export-directory.ts";
import { copySqliteToPostgres } from "./copy-sqlite-to-postgres.ts";
import { migratePostgres, pgliteDatabase } from "./postgres/database.ts";
import { PostgresAccountRepository } from "./postgres/postgres-account-repository.ts";
import { PostgresArchiveRepository } from "./postgres/postgres-archive-repository.ts";
import { openDatabase } from "./sqlite/database.ts";
import { SqliteAccountRepository } from "./sqlite/sqlite-account-repository.ts";
import { SqliteArchiveRepository } from "./sqlite/sqlite-archive-repository.ts";

const FIXTURES = join(import.meta.dirname, "../importers/instagram/__fixtures__");
const OWNER = "local" as UserId;

test("an archive copied from SQLite reads back the same on Postgres, accounts included", async () => {
  const sqlite = openDatabase(":memory:");
  const from = new SqliteArchiveRepository(sqlite);
  await ingestInstagramExport(from, readExportDirectory(FIXTURES).files, { ownerId: OWNER, importedAt: "2026-10-01T09:00:00.000Z" });
  const sqliteAccounts = new Accounts(new SqliteAccountRepository(sqlite), { adminEmail: "owner@example.test" });
  const signedIn = await sqliteAccounts.signUpWithPassword("owner@example.test", "correct horse battery");
  assert.ok(signedIn.ok);

  const pg = pgliteDatabase(new PGlite());
  await migratePostgres(pg);
  const summary = await copySqliteToPostgres(sqlite, pg);
  assert.ok(summary.archive_items! > 0 && summary.source_records! > 0);
  assert.equal(summary.users, 1);

  const to = new PostgresArchiveRepository(pg);
  const ids = await from.listArchiveItemIds(OWNER);
  assert.deepEqual(await to.listArchiveItemIds(OWNER), ids);
  for (const id of ids) assert.deepEqual(await to.getArchiveItemAggregate(id), await from.getArchiveItemAggregate(id), id);
  for (const query of ["sketchbook", "embroidery floral", "paris"]) {
    const search = async (repo: SqliteArchiveRepository | PostgresArchiveRepository) =>
      (await repo.searchArchiveItems(OWNER, query, { sources: MAIN_ARCHIVE_SOURCES })).hits.map((h) => [h.item.id, h.score]);
    assert.deepEqual(await search(to), await search(from), query);
  }

  // The session made on SQLite still signs in on Postgres; the admin is still the admin.
  if (signedIn.ok) {
    const user = await new Accounts(new PostgresAccountRepository(pg)).userForSession(signedIn.sessionToken);
    assert.deepEqual([user?.id, user?.isAdmin], [OWNER, true]);
    // So does the password.
    assert.ok((await new Accounts(new PostgresAccountRepository(pg)).signInWithPassword("owner@example.test", "correct horse battery")).ok);
  }
  await assert.rejects(copySqliteToPostgres(sqlite, pg), /already holds archive items/);
  await pg.close();
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { migratePostgres, pgliteDatabase, splitStatements } from "./database.ts";
import { POSTGRES_MIGRATIONS } from "./migrations.ts";

test("the Postgres schema applies, and applying it again changes nothing", async () => {
  const db = pgliteDatabase(new PGlite());
  await migratePostgres(db);
  await migratePostgres(db);
  const { rows } = await db.query<{ name: string }>("SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY 1");
  assert.deepEqual(rows.map((r) => r.name), [
    "ai_enrichment_claims", "ai_enrichment_failures", "ai_organizations", "archive_items", "curated_organizations", "invites",
    "media_assets", "media_retrieval_requests", "original_metadata", "password_failures", "schema_migrations", "search_documents", "sessions",
    "sign_in_links", "source_records", "users",
  ]);
  assert.equal((await db.query<{ n: number }>("SELECT count(*)::int AS n FROM schema_migrations")).rows[0]?.n, POSTGRES_MIGRATIONS.length);
  await db.close();
});

test("AI organizations can't be edited once written", async () => {
  const db = pgliteDatabase(new PGlite());
  await migratePostgres(db);
  await db.query("INSERT INTO archive_items VALUES ('i', 'o', 'shortcode', 'x', 'post', 'u', 't', 't')");
  await db.query("INSERT INTO ai_organizations (id, archive_item_id, fields_json, confidence, taxonomy_version, provider, model, prompt_version, created_at) VALUES ('a', 'i', '{}', 0.5, 'v', 'p', 'm', 'pv', 't')");
  await assert.rejects(db.query("UPDATE ai_organizations SET model = 'n'"), /immutable/);
  await db.close();
});

test("statements split on line-ending semicolons, keeping $$ bodies whole", () => {
  assert.deepEqual(splitStatements("CREATE A;\n-- note\nCREATE FUNCTION f() AS $$\nBEGIN\n  x;\nEND;\n$$;\nCREATE B;"), [
    "CREATE A;",
    "CREATE FUNCTION f() AS $$\nBEGIN\n  x;\nEND;\n$$;",
    "CREATE B;",
  ]);
});

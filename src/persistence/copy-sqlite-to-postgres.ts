/**
 * Copies a whole SQLite archive (every owner's items, sources, metadata,
 * media records, AI and curated organizations, retrieval queue, failures and
 * accounts) into an empty Postgres database, row for row, in one transaction:
 * all of it arrives or none does. Insertion order is kept where it carries
 * meaning (source records and AI organizations, by SQLite rowid). Short-lived
 * rows (enrichment claims) are left behind, and search text is rebuilt by
 * Postgres on the first search.
 */
import type { DatabaseSync } from "node:sqlite";
import type { PgDatabase } from "./postgres/database.ts";

/** In dependency order: a row's references are copied before it. */
const TABLES: readonly { name: string; order: string }[] = [
  { name: "archive_items", order: "id" },
  { name: "source_records", order: "rowid" },
  { name: "original_metadata", order: "archive_item_id, field" },
  { name: "media_assets", order: "role = 'derived_frame', id" },
  { name: "ai_organizations", order: "rowid" },
  { name: "curated_organizations", order: "archive_item_id" },
  { name: "media_retrieval_requests", order: "archive_item_id" },
  { name: "ai_enrichment_failures", order: "archive_item_id" },
  { name: "users", order: "created_at, id" },
  { name: "sign_in_links", order: "created_at, token_hash" },
  { name: "sessions", order: "created_at, token_hash" },
  { name: "invites", order: "created_at, code_hash" },
];

/** SQLite stores these as 0/1; Postgres as booleans. */
const BOOLEAN_COLUMNS = new Set(["users.is_admin"]);

export type CopySummary = Record<string, number>;

export async function copySqliteToPostgres(
  sqlite: DatabaseSync,
  postgres: PgDatabase,
  options: { onTable?: (table: string, rows: number) => void } = {},
): Promise<CopySummary> {
  const existing = await postgres.query<{ n: number }>("SELECT count(*)::int AS n FROM archive_items");
  if ((existing.rows[0]?.n ?? 0) > 0) throw new Error("The Postgres database already holds archive items; copy only into an empty one.");

  const summary: CopySummary = {};
  await postgres.transaction(async (tx) => {
    for (const table of TABLES) {
      const columns = (sqlite.prepare(`PRAGMA table_info(${table.name})`).all() as { name: string }[]).map((c) => c.name);
      const rows = sqlite.prepare(`SELECT ${columns.join(", ")} FROM ${table.name} ORDER BY ${table.order}`).all() as Record<string, unknown>[];
      // Batches small enough to stay well under Postgres's 65,535 parameters per statement.
      const batchSize = Math.max(1, Math.floor(30_000 / columns.length));
      for (let start = 0; start < rows.length; start += batchSize) {
        const values: unknown[] = [];
        const tuples = rows.slice(start, start + batchSize).map((row) => {
          const placeholders = columns.map((column) => {
            const value = row[column] ?? null;
            values.push(BOOLEAN_COLUMNS.has(`${table.name}.${column}`) && value !== null ? value === 1 : value);
            return `$${values.length}`;
          });
          return `(${placeholders.join(", ")})`;
        });
        await tx.query(`INSERT INTO ${table.name} (${columns.join(", ")}) VALUES ${tuples.join(", ")}`, values);
      }
      summary[table.name] = rows.length;
      options.onTable?.(table.name, rows.length);
    }
  });
  return summary;
}

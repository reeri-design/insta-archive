/**
 * Copies the SQLite archive (DATABASE_PATH) into an empty Postgres database
 * (DATABASE_URL), so a hosted app starts with everything already imported,
 * fetched and described. All or nothing; the SQLite file is only read.
 *
 *   DATABASE_URL=postgres://… npm run db:copy-to-postgres
 *
 * Media files are separate: copy them with npm run media:copy-to-cloud.
 */
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { copySqliteToPostgres } from "../persistence/copy-sqlite-to-postgres.ts";
import { migratePostgres, postgresDatabase } from "../persistence/postgres/database.ts";
import { databasePathFromEnv, openDatabase } from "../persistence/sqlite/database.ts";

const USAGE = `Usage: DATABASE_URL=postgres://… npm run db:copy-to-postgres -- [options]

  --database <path>   SQLite file to copy (default: DATABASE_PATH).
  -h, --help`;

async function main(): Promise<number> {
  const { values } = parseArgs({ options: { database: { type: "string" }, help: { type: "boolean", short: "h" } } });
  const url = process.env.DATABASE_URL?.trim();
  if (values.help || !url) {
    console.log(USAGE);
    return values.help ? 0 : 1;
  }
  const sqlite = openDatabase(values.database ? resolve(values.database) : databasePathFromEnv());
  const postgres = postgresDatabase(url, { max: 1 });
  try {
    await migratePostgres(postgres);
    const started = Date.now();
    const summary = await copySqliteToPostgres(sqlite, postgres, { onTable: (table, rows) => console.log(`  ${table}: ${rows}`) });
    const total = Object.values(summary).reduce((a, b) => a + b, 0);
    console.log(`Copied ${total} rows in ${((Date.now() - started) / 1000).toFixed(1)} s. Search text is rebuilt on the first search.`);
    return 0;
  } finally {
    sqlite.close();
    await postgres.close();
  }
}

process.exitCode = await main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  return 1;
});

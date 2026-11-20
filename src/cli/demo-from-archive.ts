/**
 * Builds the demo archive from a selection of the user's own archive (see
 * src/demo/from-personal.ts). Reads the personal archive only; writes only
 * the demo archive, and refuses to run unless ARCHIVE_DATA_SOURCE=demo.
 * Offline: no network requests and no AI calls.
 *
 *   npm run demo:from-archive                 # uses demo-data/selection.json
 *   npm run demo:from-archive -- --reset      # delete the demo archive first
 *
 * The selection file lists shortcodes from the personal archive:
 *   { "shortcodes": ["C1a2B3c4D5e", …] }
 * It, like everything under demo-data/, is git-ignored: the copied items are
 * real posts by real creators and must not be committed.
 */
import { existsSync, readFileSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { parseArgs } from "node:util";
import { archiveDatabasePath, archiveMediaDir, dataSourceFromEnv } from "../config/data-source.ts";
import { buildDemoFromPersonal } from "../demo/from-personal.ts";
import { openDatabase } from "../persistence/sqlite/database.ts";

const USAGE = `Usage: npm run demo:from-archive -- [--selection <file>] [--reset]

  --selection <file>  Shortcodes to copy (default demo-data/selection.json).
  --reset             Delete the demo database and media first.
  --owner-id <id>     Archive owner (default "local").
  -h, --help`;

function main(): number {
  const { values } = parseArgs({
    options: {
      selection: { type: "string", default: "demo-data/selection.json" },
      reset: { type: "boolean", default: false },
      "owner-id": { type: "string", default: "local" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) {
    console.log(USAGE);
    return 0;
  }
  if (dataSourceFromEnv() !== "demo") {
    console.error('Refusing to run: ARCHIVE_DATA_SOURCE is not "demo" (use npm run demo:from-archive).');
    return 1;
  }
  const selectionPath = resolve(values.selection);
  if (!existsSync(selectionPath)) {
    console.error(`No selection file at ${selectionPath}.`);
    return 1;
  }
  const { shortcodes } = JSON.parse(readFileSync(selectionPath, "utf8")) as { shortcodes: string[] };

  // Both pairs are checked to be apart from each other.
  const personalEnv = { ...process.env, ARCHIVE_DATA_SOURCE: "personal" };
  const personalDatabase = archiveDatabasePath(personalEnv);
  const personalMedia = archiveMediaDir(personalEnv);
  const demoDatabase = archiveDatabasePath();
  const demoMedia = archiveMediaDir();

  if (values.reset) {
    for (const path of [demoDatabase, `${demoDatabase}-wal`, `${demoDatabase}-shm`]) rmSync(path, { force: true });
    rmSync(demoMedia, { recursive: true, force: true });
  }
  const personal = new DatabaseSync(personalDatabase, { readOnly: true });
  const demo = openDatabase(demoDatabase);
  try {
    const s = buildDemoFromPersonal({ personal, personalMediaDir: personalMedia, demo, demoMediaDir: demoMedia, shortcodes, ownerId: values["owner-id"] });
    console.log(
      `Demo archive built from your archive: ${s.items} items, ${s.sourceRecords} source records ` +
        `(${s.redactedMessages} DM records with names replaced), ${s.mediaFiles} media files ` +
        `(${(s.mediaBytes / 1e6).toFixed(1)} MB), ${s.aiOrganizations} AI organizations.`,
    );
    if (s.missing.length) console.log(`  not found in your archive: ${s.missing.join(", ")}`);
    console.log(`  database: ${demoDatabase}\n  media:    ${demoMedia}`);
    return 0;
  } finally {
    personal.close();
    demo.close();
  }
}

try {
  process.exit(main());
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}

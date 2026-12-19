/**
 * Copies the archive's stored media from the local folder (MEDIA_STORAGE_DIR)
 * to Cloudflare R2 (the R2_* settings), under the same keys, so the app can
 * switch to MEDIA_STORAGE=r2 without re-fetching anything from Instagram.
 *
 *   npm run media:copy-to-cloud              # read-only: how much would be copied
 *   npm run media:copy-to-cloud -- --apply   # copy it
 *
 * Every owner's media is included. Safe to run again: what's already in R2 is
 * skipped and nothing there is ever overwritten. The local files are kept.
 */
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { copyMedia } from "../media/copy-media.ts";
import { LocalMediaStorage, mediaStorageDirFromEnv } from "../media/local-media-storage.ts";
import { r2StorageFromEnv } from "../media/media-storage-from-env.ts";
import { openArchiveRepository } from "../persistence/open-archive-repository.ts";

const USAGE = `Usage: npm run media:copy-to-cloud -- [options]

  --apply              Copy (default: only report what would be copied).
  --database <path>    SQLite file (default: Postgres if DATABASE_URL is set, else DATABASE_PATH).
  --media-dir <path>   Local media folder (default: MEDIA_STORAGE_DIR).
  --concurrency <n>    Uploads at once (default 4).
  -h, --help`;

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: {
      apply: { type: "boolean", default: false },
      database: { type: "string" },
      "media-dir": { type: "string" },
      concurrency: { type: "string", default: "4" },
      help: { type: "boolean", short: "h" },
    },
  });
  const concurrency = Number(values.concurrency);
  if (values.help || !(concurrency >= 1)) {
    console.log(USAGE);
    return values.help ? 0 : 1;
  }

  const archive = await openArchiveRepository(values.database ? { databasePath: values.database } : {});
  let keys: string[];
  try {
    const rows = await archive.rows<{ key: string | null; bytes: number | null }>({
      sqlite: "SELECT json_extract(retrieval_json, '$.storageKey') AS key, json_extract(retrieval_json, '$.byteLength') AS bytes FROM media_assets WHERE retrieval_status = 'stored'",
      postgres: "SELECT retrieval_json::jsonb ->> 'storageKey' AS key, (retrieval_json::jsonb ->> 'byteLength')::float8 AS bytes FROM media_assets WHERE retrieval_status = 'stored'",
    });
    keys = rows.flatMap((r) => (r.key ? [r.key] : []));
    const total = rows.reduce((sum, r) => sum + (r.bytes ?? 0), 0);
    console.log(`${keys.length} stored media files (${(total / 1e9).toFixed(2)} GB recorded) in ${archive.description}.`);
  } finally {
    await archive.close();
  }
  if (!values.apply) {
    console.log("Read-only. Pass --apply to copy them to R2.");
    return 0;
  }

  const from = new LocalMediaStorage(values["media-dir"] ? resolve(values["media-dir"]) : mediaStorageDirFromEnv());
  const to = r2StorageFromEnv();
  let lastShown = 0;
  const result = await copyMedia({
    keys,
    from,
    to,
    concurrency,
    onProgress: (done, total) => {
      if (done === total || Date.now() - lastShown > 5000) {
        lastShown = Date.now();
        console.log(`  ${done}/${total}`);
      }
    },
  });
  console.log(`Copied ${result.copied} (${(result.copiedBytes / 1e9).toFixed(2)} GB); ${result.alreadyThere} were already in R2; ${result.failed.length} failed.`);
  for (const f of result.failed.slice(0, 20)) console.log(`  failed: ${f.key}: ${f.error}`);
  if (result.failed.length > 20) console.log(`  … and ${result.failed.length - 20} more. Run again to retry them.`);
  return result.failed.length > 0 ? 1 : 0;
}

process.exitCode = await main();

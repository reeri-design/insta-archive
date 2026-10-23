/**
 * Copies the real AI organizations of an enriched demo archive into the demo
 * manifest (src/demo/dataset/manifest.json; see src/demo/capture-ai.ts for
 * the safeguards). Fills only items without one, never replaces a recorded
 * one, and makes no AI or network calls: it only reads the database it is
 * given, read-only. Without --write it only reports what it would copy.
 *
 *   npm run demo:capture-ai -- --database <demo archive.sqlite>           # report
 *   npm run demo:capture-ai -- --database <demo archive.sqlite> --write   # update the manifest
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import type { UserId } from "../domain/archive-item.ts";
import { manifestWithAi, openDemoDatabaseForReading, planAiCapture, storedAiOrganizations } from "../demo/capture-ai.ts";
import { DEMO_DATASET_DIR, validateDemoManifest, type DemoManifest } from "../demo/manifest.ts";

const USAGE = `Usage: npm run demo:capture-ai -- --database <path> [--write]

  --database <path>  The enriched demo archive's SQLite file (required; opened read-only).
  --write            Update src/demo/dataset/manifest.json. Otherwise only report.
  --owner-id <id>    Archive owner (default "local", as the app uses).
  -h, --help`;

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: {
      database: { type: "string" },
      write: { type: "boolean", default: false },
      "owner-id": { type: "string", default: "local" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) {
    console.log(USAGE);
    return 0;
  }

  const manifestPath = join(DEMO_DATASET_DIR, "manifest.json");
  const text = readFileSync(manifestPath, "utf8");
  const manifest = JSON.parse(text) as DemoManifest;
  const db = openDemoDatabaseForReading(values.database);
  let plan;
  try {
    plan = planAiCapture(manifest, await storedAiOrganizations(db, values["owner-id"] as UserId, manifest));
  } finally {
    db.close();
  }

  for (const [shortcode, record] of plan.fill) console.log(`  + ${shortcode}  ${record.provider} ${record.model} (${record.promptVersion}, ${record.createdAt})`);
  const differing = plan.kept.filter((k) => k.differs).map((k) => k.shortcode);
  console.log(`${plan.fill.size} to copy; ${plan.kept.length} already recorded (kept as they are${differing.length ? `; the database differs for ${differing.join(", ")}` : ""}).`);
  if (plan.notEnriched.length) console.log(`Not enriched yet: ${plan.notEnriched.join(", ")}`);
  if (plan.withoutMedia.length) console.log(`Without media, left unenriched: ${plan.withoutMedia.join(", ")}`);

  if (!values.write || plan.fill.size === 0) {
    if (plan.fill.size > 0) console.log("Report only: run again with --write to update the manifest.");
    return 0;
  }
  const updated = manifestWithAi(text, plan.fill);
  const errors = validateDemoManifest(JSON.parse(updated) as DemoManifest);
  if (errors.length > 0) {
    console.error(`Not written: the updated manifest would be invalid:\n  ${errors.join("\n  ")}`);
    return 1;
  }
  writeFileSync(manifestPath, updated);
  console.log(`Manifest updated: ${plan.fill.size} AI organizations added.`);
  return 0;
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  },
);

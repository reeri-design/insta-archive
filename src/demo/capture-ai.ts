/**
 * Copies real AI organizations from a seeded and enriched demo archive into
 * the demo manifest, so seeding can add them later without calling an AI
 * provider (see manifest.ts, seed-demo.ts). Run by src/cli/capture-demo-ai.ts.
 *
 * Safeguards:
 * - Reads only a database it is explicitly given, opened read-only, and only
 *   when the demo archive is selected. Anything at or near the personal
 *   archive's locations is refused, as is a database holding any item that is
 *   not a demo item, or one whose schema differs from this code's.
 * - Fills only items whose manifest record is missing (`"ai": null`); a
 *   recorded organization is never replaced. Items without media are left
 *   unenriched.
 * - Copies each organization exactly as stored: its id, fields, confidence,
 *   taxonomy version, provider, model, prompt version and time.
 * - Rewrites only the `"ai": null` of each filled item, so every other byte of
 *   the manifest stays as it was, and checks the result before returning it.
 */
import { existsSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { DatabaseSync } from "node:sqlite";
import { dataSourceFromEnv, personalArchiveOverlap } from "../config/data-source.ts";
import type { AiOrganization, UserId } from "../domain/archive-item.ts";
import { MIGRATIONS } from "../persistence/sqlite/migrations.ts";
import { SqliteArchiveRepository } from "../persistence/sqlite/sqlite-archive-repository.ts";
import { DEMO_SHORTCODE, hasDemoMedia, type DemoAiOrganization, type DemoManifest } from "./manifest.ts";

type Env = Readonly<Record<string, string | undefined>>;

export class DemoCaptureError extends Error {
  override name = "DemoCaptureError";
}

/**
 * Opens the demo archive at `path` for reading only, after the safeguards
 * above. The caller closes it.
 */
export function openDemoDatabaseForReading(path: string | undefined, env: Env = process.env): DatabaseSync {
  if (!path?.trim()) throw new DemoCaptureError("No database given: name the demo archive's database explicitly (--database <path>)");
  if (dataSourceFromEnv(env) !== "demo") throw new DemoCaptureError('Refusing: ARCHIVE_DATA_SOURCE is not "demo" (use npm run demo:capture-ai)');
  const personal = personalArchiveOverlap(path, env);
  if (personal) throw new DemoCaptureError(`Refusing ${path}: it is at or near ${personal}. Only a demo archive is read.`);
  if (!existsSync(path)) throw new DemoCaptureError(`No database at ${path}`);

  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const { user_version: version } = db.prepare("PRAGMA user_version").get() as { user_version: number };
    if (version !== MIGRATIONS.length) {
      throw new DemoCaptureError(`${path} has schema version ${version}, this code ${MIGRATIONS.length}: seed it with this code first (it is never migrated here)`);
    }
    const items = db.prepare("SELECT identity_kind AS kind, identity_value AS value FROM archive_items").all() as { kind: string; value: string }[];
    const foreign = items.filter((i) => i.kind !== "shortcode" || !DEMO_SHORTCODE.test(i.value));
    if (foreign.length > 0) throw new DemoCaptureError(`Refusing ${path}: ${foreign.length} of its items are not demo items, so it is not a demo archive`);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

/** An AI organization as the manifest records it: everything stored, except which item it belongs to. */
export function demoAiRecordOf(organization: AiOrganization): DemoAiOrganization {
  const { id, fields, confidence, taxonomyVersion, provider, model, promptVersion, createdAt } = organization;
  return { id, fields, confidence, taxonomyVersion, provider, model, promptVersion, createdAt };
}

/** Each manifest item's newest stored AI organization (as search uses), by shortcode; items without one are absent. */
export async function storedAiOrganizations(db: DatabaseSync, ownerId: UserId, manifest: DemoManifest): Promise<Map<string, DemoAiOrganization>> {
  const repository = new SqliteArchiveRepository(db);
  const found = new Map<string, DemoAiOrganization>();
  for (const item of manifest.items) {
    const stored = await repository.findArchiveItemByIdentity(ownerId, { kind: "shortcode", shortcode: item.shortcode });
    if (!stored) continue;
    const suggestions = (await repository.getArchiveItemAggregate(stored.id))?.aiSuggestions ?? [];
    const newest = [...suggestions].sort((a, b) => (a.createdAt === b.createdAt ? (a.id < b.id ? 1 : -1) : a.createdAt < b.createdAt ? 1 : -1))[0];
    if (newest) found.set(item.shortcode, demoAiRecordOf(newest));
  }
  return found;
}

export type AiCapturePlan = {
  /** Organizations to add, by shortcode: the item had none in the manifest. */
  fill: Map<string, DemoAiOrganization>;
  /** Items that already have one in the manifest (never replaced), and whether the database holds a different one. */
  kept: { shortcode: string; differs: boolean }[];
  /** Items with media but no AI organization in the database yet. */
  notEnriched: string[];
  /** Items without media: left unenriched, even if the database has an organization for them. */
  withoutMedia: string[];
};

export function planAiCapture(manifest: DemoManifest, stored: ReadonlyMap<string, DemoAiOrganization>): AiCapturePlan {
  const plan: AiCapturePlan = { fill: new Map(), kept: [], notEnriched: [], withoutMedia: [] };
  for (const item of manifest.items) {
    const record = stored.get(item.shortcode);
    if (item.ai) plan.kept.push({ shortcode: item.shortcode, differs: record !== undefined && !isDeepStrictEqual(asJson(record), asJson(item.ai)) });
    else if (!hasDemoMedia(item.media)) plan.withoutMedia.push(item.shortcode);
    else if (record) plan.fill.set(item.shortcode, record);
    else plan.notEnriched.push(item.shortcode);
  }
  return plan;
}

/**
 * The manifest text with each filled item's `"ai": null` replaced by its
 * organization (indented to match), and nothing else changed. Throws if an
 * item to fill already has a record, or if the result would differ from the
 * manifest in anything but those fills.
 */
export function manifestWithAi(text: string, fill: ReadonlyMap<string, DemoAiOrganization>): string {
  const manifest = JSON.parse(text) as DemoManifest;
  let result = text;
  for (const [shortcode, record] of fill) {
    const item = manifest.items.find((i) => i.shortcode === shortcode);
    if (!item) throw new DemoCaptureError(`${shortcode} is not in the manifest`);
    if (item.ai !== null) throw new DemoCaptureError(`${shortcode} already has an AI organization; it is never replaced`);
    const start = result.indexOf(`"shortcode": ${JSON.stringify(shortcode)}`);
    const next = result.indexOf('"shortcode":', start + 1);
    const at = result.indexOf('"ai": null', start);
    if (start < 0 || at < 0 || (next >= 0 && at > next)) throw new DemoCaptureError(`Cannot find ${shortcode}'s "ai": null in the manifest text`);
    const indent = result.slice(result.lastIndexOf("\n", at) + 1, at);
    const json = JSON.stringify(record, null, 2).replaceAll("\n", `\n${indent}`);
    result = `${result.slice(0, at)}"ai": ${json}${result.slice(at + '"ai": null'.length)}`;
  }
  const expected = structuredClone(manifest);
  for (const item of expected.items) if (fill.has(item.shortcode)) item.ai = fill.get(item.shortcode)!;
  if (!isDeepStrictEqual(JSON.parse(result), asJson(expected))) throw new DemoCaptureError("The rewritten manifest differs from the expected one; nothing written");
  return result;
}

/** As it reads back from JSON (absent optional fields dropped). */
const asJson = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, describe, test } from "node:test";
import type { AiOrganizationId, UserId } from "../domain/archive-item.ts";
import { LocalMediaStorage } from "../media/local-media-storage.ts";
import { openDatabase } from "../persistence/sqlite/database.ts";
import { SqliteArchiveRepository } from "../persistence/sqlite/sqlite-archive-repository.ts";
import { manifestWithAi, openDemoDatabaseForReading, planAiCapture, storedAiOrganizations } from "./capture-ai.ts";
import { DEMO_DATASET_DIR, type DemoAiOrganization, type DemoManifest } from "./manifest.ts";
import { seedDemoArchive } from "./seed-demo.ts";

const OWNER = "local" as UserId;
const committedText = readFileSync(join(DEMO_DATASET_DIR, "manifest.json"), "utf8");
const committed = JSON.parse(committedText) as DemoManifest;

/** The committed manifest with some items' AI records taken out (as new, unenriched items would be). */
const withoutAi = (manifest: DemoManifest, ...shortcodes: string[]): DemoManifest => {
  const copy = structuredClone(manifest);
  for (const item of copy.items) if (shortcodes.includes(item.shortcode)) item.ai = null;
  return copy;
};

const newRecord = (shortcode: string, createdAt: string): DemoAiOrganization => ({
  id: `local:shortcode:${shortcode}:ai:${createdAt}`,
  fields: { type: "reference", category: "test", tags: ["captured tag"], summary: "A recorded summary.", usefulFor: ["checking the copy"] },
  confidence: 0.73,
  taxonomyVersion: "v1",
  provider: "test-provider",
  model: "test-model:1",
  promptVersion: "organize-v1/media",
  createdAt,
});

describe("copying AI organizations from a demo archive into the manifest", () => {
  let dir: string;
  let demoDb: string;
  let env: Record<string, string>;
  // Seeded without Cat11's and Room03's records; Cat11 then enriched, Bloom08 re-enriched (a newer, different record).
  const seededManifest = withoutAi(committed, "DemoCat11", "DemoRoom03");
  const cat11 = newRecord("DemoCat11", "2026-11-01T10:00:00.000Z");
  const bloom08 = newRecord("DemoBloom08", "2026-11-02T10:00:00.000Z");

  before(async () => {
    dir = mkdtempSync(join(tmpdir(), "insta-archive-capture-"));
    mkdirSync(join(dir, "personal", "media"), { recursive: true });
    writeFileSync(join(dir, "personal", "archive.sqlite"), "personal database bytes");
    demoDb = join(dir, "demo", "archive.sqlite");
    env = { ARCHIVE_DATA_SOURCE: "demo", DATABASE_PATH: join(dir, "personal", "archive.sqlite"), MEDIA_STORAGE_DIR: join(dir, "personal", "media") };
    const db = openDatabase(demoDb);
    try {
      const repository = new SqliteArchiveRepository(db);
      await seedDemoArchive({ repository, storage: new LocalMediaStorage(join(dir, "demo", "media")), ownerId: OWNER, manifest: seededManifest });
      for (const [shortcode, record] of [["DemoCat11", cat11], ["DemoBloom08", bloom08]] as const) {
        const item = await repository.findArchiveItemByIdentity(OWNER, { kind: "shortcode", shortcode });
        await repository.appendAiOrganization({ ...record, id: record.id as AiOrganizationId, archiveItemId: item!.id });
      }
    } finally {
      db.close();
    }
  });
  after(() => rmSync(dir, { recursive: true, force: true }));

  const capture = async (manifest: DemoManifest) => {
    const db = openDemoDatabaseForReading(demoDb, env);
    try {
      return planAiCapture(manifest, await storedAiOrganizations(db, OWNER, manifest));
    } finally {
      db.close();
    }
  };

  test("fills only missing records, keeps recorded ones, and leaves items without media unenriched", async () => {
    // Disk12 stands in for an item without media: the database has a record for it, which is still not copied.
    const manifest = structuredClone(seededManifest);
    const disk = manifest.items.find((i) => i.shortcode === "DemoDisk12")!;
    disk.media = { textOnly: true };
    disk.ai = null;
    const plan = await capture(manifest);
    assert.deepEqual([...plan.fill.keys()], ["DemoCat11"]);
    assert.deepEqual(plan.notEnriched, ["DemoRoom03"]);
    assert.deepEqual(plan.withoutMedia, ["DemoDisk12"]);
    assert.deepEqual(plan.kept.filter((k) => k.differs).map((k) => k.shortcode), ["DemoBloom08"], "a newer record never replaces the recorded one");
    assert.equal(plan.kept.length, 9);
  });

  test("copies the record exactly as stored: provider, model, prompt and taxonomy versions, confidence and time", async () => {
    const plan = await capture(seededManifest);
    assert.deepEqual(plan.fill.get("DemoCat11"), cat11);
  });

  test("rewrites only the filled items' records, leaving every other byte of the manifest as it was", () => {
    const text = `${JSON.stringify(seededManifest, null, 2)}\n`;
    const updated = manifestWithAi(text, new Map([["DemoCat11", cat11]]));
    const expected = structuredClone(seededManifest);
    expected.items.find((i) => i.shortcode === "DemoCat11")!.ai = cat11;
    assert.equal(updated, `${JSON.stringify(expected, null, 2)}\n`);
    assert.equal(manifestWithAi(committedText, new Map()), committedText, "the committed manifest is untouched when there is nothing to fill");
  });

  test("never replaces a recorded organization", () => {
    assert.throws(() => manifestWithAi(committedText, new Map([["DemoBloom08", bloom08]])), /already has an AI organization; it is never replaced/);
    assert.throws(() => manifestWithAi(committedText, new Map([["DemoNope99", bloom08]])), /not in the manifest/);
  });

  test("opens the database read-only and changes nothing in it", async () => {
    const fingerprint = () => readdirSync(join(dir, "demo")).filter((f) => f.endsWith(".sqlite") || f.includes(".sqlite-"))
      .map((f) => `${f}:${createHash("sha256").update(readFileSync(join(dir, "demo", f))).digest("hex")}`).sort();
    const before = fingerprint();
    await capture(seededManifest);
    const db = openDemoDatabaseForReading(demoDb, env);
    try {
      assert.throws(() => db.exec("DELETE FROM ai_organizations"), /readonly/i);
    } finally {
      db.close();
    }
    assert.deepEqual(fingerprint(), before);
  });

  test("needs an explicitly named database and the demo archive selected", () => {
    assert.throws(() => openDemoDatabaseForReading(undefined, env), /name the demo archive's database explicitly/);
    assert.throws(() => openDemoDatabaseForReading(demoDb, { ...env, ARCHIVE_DATA_SOURCE: "personal" }), /ARCHIVE_DATA_SOURCE is not "demo"/);
    assert.throws(() => openDemoDatabaseForReading(demoDb, { DATABASE_PATH: env.DATABASE_PATH! }), /ARCHIVE_DATA_SOURCE is not "demo"/);
    assert.throws(() => openDemoDatabaseForReading(join(dir, "demo", "missing.sqlite"), env), /No database at/);
  });

  test("refuses the personal archive's database, anything in its folder or media, and the usual ./data locations", () => {
    for (const path of [env.DATABASE_PATH!, join(dir, "personal", "copy.sqlite"), join(env.MEDIA_STORAGE_DIR!, "x.sqlite"), resolve("data", "insta-archive.sqlite")]) {
      assert.throws(() => openDemoDatabaseForReading(path, env), /near the personal archive's/, path);
    }
  });

  test("refuses a database that holds anything but demo items, or has another schema version", () => {
    const foreign = join(dir, "foreign", "archive.sqlite");
    const db = openDatabase(foreign);
    db.prepare(`INSERT INTO archive_items (id, owner_id, identity_kind, identity_value, kind, canonical_url, created_at, updated_at)
                VALUES ('x', 'local', 'shortcode', 'CmhJ9UlADxI', 'post', 'https://www.instagram.com/p/CmhJ9UlADxI/', '2026-01-01', '2026-01-01')`).run();
    db.close();
    assert.throws(() => openDemoDatabaseForReading(foreign, env), /not demo items, so it is not a demo archive/);

    const old = join(dir, "old", "archive.sqlite");
    const oldDb = openDatabase(old);
    oldDb.exec("PRAGMA user_version = 1");
    oldDb.close();
    assert.throws(() => openDemoDatabaseForReading(old, env), /schema version 1/);
  });
});

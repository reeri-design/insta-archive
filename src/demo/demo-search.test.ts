import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { isDeepStrictEqual } from "node:util";
import type { DatabaseSync } from "node:sqlite";
import type { UserId } from "../domain/archive-item.ts";
import { LocalMediaStorage } from "../media/local-media-storage.ts";
import { openDatabase } from "../persistence/sqlite/database.ts";
import { SqliteArchiveRepository } from "../persistence/sqlite/sqlite-archive-repository.ts";
import { loadDemoManifest, type DemoSearchCase } from "./manifest.ts";
import { searchCaseFailures } from "./search-cases.ts";
import { seedDemoArchive } from "./seed-demo.ts";

const OWNER = "local" as UserId;
const manifest = loadDemoManifest();

/**
 * The 11 search cases of the original 12-item dataset, exactly as committed.
 * They must stay in the manifest unchanged and keep passing as the dataset
 * grows: new content that crowds one out is changed, never the case.
 */
const BASELINE_SEARCH_CASES: DemoSearchCase[] = [
  { query: "breakfast bowls", matches: "caption", expect: [{ shortcode: "DemoClay02", withinTop: 1, field: "caption" }] },
  { query: "windowsill", matches: "caption", expect: [{ shortcode: "DemoShelf04", withinTop: 1, field: "caption" }] },
  { query: "#watercolor", matches: "hashtag", expect: [{ shortcode: "DemoPaint07", withinTop: 1, field: "caption" }] },
  { query: "slow travel", matches: "hashtag", expect: [{ shortcode: "DemoLake10", withinTop: 1, field: "caption" }] },
  { query: "@herbarium.notes", matches: "creator", expect: [{ shortcode: "DemoBloom08", withinTop: 1, field: "creator" }] },
  { query: "Wheel & Kiln", matches: "creator", expect: [{ shortcode: "DemoClay02", withinTop: 1, field: "creator" }] },
  { query: "castle viewpoint", matches: "note", expect: [{ shortcode: "DemoTram09", withinTop: 1, field: "note" }] },
  { query: "denim jacket", matches: "ai", expect: [{ shortcode: "DemoDenim05", withinTop: 1, field: "summary" }] },
  { query: "graffiti", matches: "ai", expect: [{ shortcode: "DemoTram09", withinTop: 1, field: "tags" }] },
  { query: "wingback chair", matches: "ai", expect: [{ shortcode: "DemoRoom03", withinTop: 1, field: "summary" }] },
  { query: "snow-capped mountain", matches: "ai", expect: [{ shortcode: "DemoLake10", withinTop: 1, field: "summary" }] },
];

/** The original 12 items, and a digest of them as committed (content, media and AI records): they never change. */
const BASELINE_ITEMS = ["DemoKnit01", "DemoClay02", "DemoRoom03", "DemoShelf04", "DemoDenim05", "DemoRack06", "DemoPaint07", "DemoBloom08", "DemoTram09", "DemoLake10", "DemoCat11", "DemoDisk12"];
const BASELINE_ITEMS_SHA256 = "060e35664c292bad9709680a345f71fdbd1a3bd9fa8aafeddcd147e48e9cab2a";
const digestOf = (shortcodes: readonly string[]) =>
  createHash("sha256").update(JSON.stringify(shortcodes.map((sc) => manifest.items.find((i) => i.shortcode === sc) ?? null))).digest("hex");

describe("the demo dataset's baseline", () => {
  test("keeps the original 12 items, their media and AI records, exactly as committed", () => {
    assert.equal(digestOf(BASELINE_ITEMS), BASELINE_ITEMS_SHA256);
  });

  test("keeps the original 11 search cases, unchanged", () => {
    for (const baseline of BASELINE_SEARCH_CASES) {
      assert.ok(manifest.searchCases.some((c) => isDeepStrictEqual(c, baseline)), `"${baseline.query}" is missing or changed`);
    }
  });
});

/** Every search case in the demo manifest, against a freshly seeded demo archive. */
describe("demo search cases", () => {
  let dir: string;
  let db: DatabaseSync;
  let repository: SqliteArchiveRepository;
  before(async () => {
    dir = mkdtempSync(join(tmpdir(), "insta-archive-demo-search-"));
    db = openDatabase(join(dir, "archive.sqlite"));
    repository = new SqliteArchiveRepository(db);
    await seedDemoArchive({ repository, storage: new LocalMediaStorage(join(dir, "media")), ownerId: OWNER });
  });
  after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });

  for (const c of manifest.searchCases) {
    test(`${c.matches}: "${c.query}"`, async () => {
      assert.deepEqual(await searchCaseFailures(repository, OWNER, c), []);
    });
  }

  // The checker itself, on the seeded dataset: each rule reports when it is broken.
  test("reports a case that finds too much, an excluded item, or results for a no-result query", async () => {
    const failures = async (c: DemoSearchCase) => (await searchCaseFailures(repository, OWNER, c)).join("\n");
    // "color palette" is an AI tag of several items (Shelf04, Paint07, Tram09, Disk12).
    assert.match(await failures({ query: "color palette", matches: "multi", expect: [{ shortcode: "DemoPaint07", withinTop: 10 }], maxResults: 1 }), /at most 1 results/);
    assert.match(await failures({ query: "color palette", matches: "multi", expect: [{ shortcode: "DemoPaint07", withinTop: 10 }], exclude: ["DemoShelf04"] }), /DemoShelf04 must not be found/);
    assert.match(await failures({ query: "graffiti", matches: "none", expect: [] }), /should find nothing/);
    assert.match(await failures({ query: "graffiti", matches: "ai", expect: [{ shortcode: "DemoCat11", withinTop: 1 }] }), /DemoCat11 within the top 1/);
    assert.match(await failures({ query: "graffiti", matches: "ai", expect: [{ shortcode: "DemoTram09", withinTop: 1, field: "note" }] }), /matched in note/);
    assert.match(await failures({ query: "breakfast bowls", matches: "ai", expect: [{ shortcode: "DemoClay02", withinTop: 1 }] }), /must not match through its caption/);
  });

  test("passes a case that holds: expected items in rank, within maxResults, nothing excluded; and a query that finds nothing", async () => {
    assert.deepEqual(await searchCaseFailures(repository, OWNER, {
      query: "graffiti", matches: "ai", expect: [{ shortcode: "DemoTram09", withinTop: 1, field: "tags" }], maxResults: 1, exclude: ["DemoCat11"],
    }), []);
    assert.deepEqual(await searchCaseFailures(repository, OWNER, { query: "submarine", matches: "none", expect: [] }), []);
  });
});

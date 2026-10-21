import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import type { DatabaseSync } from "node:sqlite";
import type { UserId } from "../domain/archive-item.ts";
import { MAIN_ARCHIVE_SOURCES } from "../domain/archive-scope.ts";
import { LocalMediaStorage } from "../media/local-media-storage.ts";
import { openDatabase } from "../persistence/sqlite/database.ts";
import { SqliteArchiveRepository } from "../persistence/sqlite/sqlite-archive-repository.ts";
import { loadDemoManifest } from "./manifest.ts";
import { seedDemoArchive } from "./seed-demo.ts";

const OWNER = "local" as UserId;
const manifest = loadDemoManifest();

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
      const { hits } = await repository.searchArchiveItems(OWNER, c.query, { sources: MAIN_ARCHIVE_SOURCES });
      const ranked = hits.map((h) => (h.item.identity.kind === "shortcode" ? h.item.identity.shortcode : h.item.id));
      for (const expected of c.expect) {
        const rank = ranked.indexOf(expected.shortcode);
        assert.ok(rank >= 0 && rank < expected.withinTop, `${expected.shortcode} within the top ${expected.withinTop}; got ${JSON.stringify(ranked)}`);
        const fields = hits[rank]!.matchedFields;
        if (expected.field) assert.ok((fields as string[]).includes(expected.field), `${expected.shortcode} matched in ${expected.field}; got ${fields.join(", ")}`);
        // AI and note cases must be found without the caption: the words are only in the AI's description or the user's note.
        if (c.matches === "ai" || c.matches === "note") assert.ok(!fields.includes("caption"), `${expected.shortcode} must not match through its caption`);
      }
    });
  }
});

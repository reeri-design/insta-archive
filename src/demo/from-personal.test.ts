import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { openDatabase } from "../persistence/sqlite/database.ts";
import { buildDemoFromPersonal } from "./from-personal.ts";

const NOW = "2026-01-01T00:00:00.000Z";

function seedPersonal(mediaDir: string) {
  const db = openDatabase(":memory:");
  const add = (sql: string, ...args: (string | number | null)[]) => db.prepare(sql).run(...args);
  for (const [id, sc] of [["i1", "AAA"], ["i2", "BBB"]] as const) {
    add(`INSERT INTO archive_items VALUES (?, 'local', 'shortcode', ?, 'post', ?, ?, ?)`, id, sc, `https://www.instagram.com/p/${sc}/`, NOW, NOW);
  }
  add(
    `INSERT INTO source_records (id, archive_item_id, source, original_url, occurred_at, message_json, export_file, raw_json, imported_at)
     VALUES ('s1', 'i1', 'messages', 'https://www.instagram.com/p/AAA/', ?, ?, ?, ?, ?)`,
    NOW,
    JSON.stringify({ threadId: "inbox/priya_123", threadTitle: "Priya Sharma", senderName: "Priya Sharma", sentByOwner: false }),
    "your_instagram_activity/messages/inbox/priya_123/message_1.json",
    JSON.stringify({
      sender_name: "Priya Sharma",
      content: "Priya sent an attachment.",
      reactions: [{ reaction: "❤", actor: "Priya Sharma" }],
      share: { link: "https://www.instagram.com/p/AAA/" },
    }),
    NOW,
  );
  add(
    `INSERT INTO source_records (id, archive_item_id, source, original_url, export_file, raw_json, imported_at)
     VALUES ('s2', 'i1', 'saved', 'https://www.instagram.com/p/AAA/', 'saved.json', '{}', ?)`,
    NOW,
  );
  const key = "aa/aa/one.jpg";
  mkdirSync(join(mediaDir, "aa/aa"), { recursive: true });
  writeFileSync(join(mediaDir, key), Buffer.from([1, 2, 3, 4]));
  add(
    `INSERT INTO media_assets (id, archive_item_id, role, media_type, position, retrieval_status, retrieval_json)
     VALUES ('m1', 'i1', 'content', 'image', 0, 'stored', ?)`,
    JSON.stringify({ status: "stored", storageKey: key, mimeType: "image/jpeg", retrievedAt: NOW }),
  );
  return db;
}

test("copies selected items exactly, media byte for byte, with DM names replaced", () => {
  const root = mkdtempSync(join(tmpdir(), "demo-from-personal-"));
  const personalMedia = join(root, "p");
  const demoMedia = join(root, "d");
  const personal = seedPersonal(personalMedia);
  const demo = openDatabase(":memory:");

  const s = buildDemoFromPersonal({ personal, personalMediaDir: personalMedia, demo, demoMediaDir: demoMedia, shortcodes: ["AAA", "ZZZ"] });

  assert.deepEqual(
    { items: s.items, sourceRecords: s.sourceRecords, redacted: s.redactedMessages, files: s.mediaFiles, bytes: s.mediaBytes, missing: s.missing },
    { items: 1, sourceRecords: 2, redacted: 1, files: 1, bytes: 4, missing: ["ZZZ"] },
  );
  assert.deepEqual(readFileSync(join(demoMedia, "aa/aa/one.jpg")), Buffer.from([1, 2, 3, 4]));
  assert.equal((demo.prepare("SELECT count(*) AS n FROM archive_items").get() as { n: number }).n, 1);

  const dm = demo.prepare("SELECT * FROM source_records WHERE id = 's1'").get() as Record<string, string>;
  const everything = JSON.stringify(dm);
  assert.ok(!everything.includes("Priya"), everything);
  assert.ok(!everything.includes("priya"), everything);
  assert.deepEqual(JSON.parse(dm.message_json!), { threadId: "inbox/chat_1", threadTitle: "Chat 1", senderName: "Friend 1", sentByOwner: false });
  assert.equal(dm.export_file, "your_instagram_activity/messages/inbox/chat_1/message_1.json");
  assert.deepEqual(JSON.parse(dm.raw_json!), {
    sender_name: "Friend 1",
    content: "Friend 1 sent an attachment.",
    share: { link: "https://www.instagram.com/p/AAA/" },
  });
  // the saved record is untouched
  const saved = demo.prepare("SELECT raw_json FROM source_records WHERE id = 's2'").get() as { raw_json: string };
  assert.equal(saved.raw_json, "{}");
});

test("refuses to add to a demo archive that already holds items", () => {
  const root = mkdtempSync(join(tmpdir(), "demo-from-personal-"));
  const personal = seedPersonal(join(root, "p"));
  const demo = openDatabase(":memory:");
  buildDemoFromPersonal({ personal, personalMediaDir: join(root, "p"), demo, demoMediaDir: join(root, "d"), shortcodes: ["AAA"] });
  assert.throws(
    () => buildDemoFromPersonal({ personal, personalMediaDir: join(root, "p"), demo, demoMediaDir: join(root, "d"), shortcodes: ["BBB"] }),
    /--reset/,
  );
});

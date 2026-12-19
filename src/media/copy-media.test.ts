import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { copyMedia } from "./copy-media.ts";
import { LocalMediaStorage } from "./local-media-storage.ts";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "insta-archive-copy-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

test("copies media under the same keys, skips what's already there, and carries on past failures", async () => {
  const from = new LocalMediaStorage(join(dir, "from"));
  const to = new LocalMediaStorage(join(dir, "to"));
  const bytes = (text: string) => new TextEncoder().encode(text);
  await from.put("a/one.jpg", bytes("one"));
  await from.put("a/two.mp4", bytes("two!"));
  await to.put("a/two.mp4", bytes("two!")); // copied by an earlier run

  const progress: number[] = [];
  const result = await copyMedia({ keys: ["a/one.jpg", "a/two.mp4", "a/missing.jpg", "a/one.jpg"], from, to, onProgress: (done) => progress.push(done) });
  assert.equal(result.copied, 1);
  assert.equal(result.copiedBytes, 3);
  assert.equal(result.alreadyThere, 1);
  assert.deepEqual(result.failed.map((f) => f.key), ["a/missing.jpg"]);
  assert.deepEqual(await to.read("a/one.jpg"), bytes("one"));
  assert.deepEqual(progress.sort(), [1, 2, 3]);

  const again = await copyMedia({ keys: ["a/one.jpg", "a/two.mp4"], from, to });
  assert.deepEqual([again.copied, again.alreadyThere, again.failed.length], [0, 2, 0]);
});

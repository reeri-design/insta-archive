import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveMediaLinks } from "./media-links.ts";

const card = {
  key: "Abc",
  preview: { mediaType: "image", url: "/items/Abc/media/media%3A0", storageKey: "ab/one.jpg", width: 640, height: 800 },
  viewable: [
    { mediaType: "image", url: "/items/Abc/media/media%3A0", storageKey: "ab/one.jpg", role: "content" },
    { mediaType: "video", url: "/items/Abc/media/media%3A1", storageKey: "ab/two.mp4", role: "content" },
  ],
  createdAt: new Date(0),
};

test("with cloud storage, media links point straight at signed files and storage keys never reach the browser", () => {
  const resolved = resolveMediaLinks([card], (key) => `https://r2.example.test/${key}?signed`);
  assert.equal(resolved[0]?.preview.url, "https://r2.example.test/ab/one.jpg?signed");
  assert.deepEqual(resolved[0]?.viewable.map((m) => m.url), ["https://r2.example.test/ab/one.jpg?signed", "https://r2.example.test/ab/two.mp4?signed"]);
  assert.ok(!JSON.stringify(resolved).includes("storageKey"));
  assert.equal(resolved[0]?.preview.width, 640);
  assert.ok(resolved[0]?.createdAt instanceof Date); // other values are left alone
});

test("with local files, links stay the app's own routes", () => {
  const resolved = resolveMediaLinks(card, undefined);
  assert.equal(resolved.preview.url, "/items/Abc/media/media%3A0");
  assert.ok(!JSON.stringify(resolved).includes("storageKey"));
});

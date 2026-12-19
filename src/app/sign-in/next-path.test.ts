import assert from "node:assert/strict";
import { test } from "node:test";
import { safeNext } from "./next-path.ts";

test("after signing in, only paths on this site are followed", () => {
  assert.equal(safeNext("/search?q=clay"), "/search?q=clay");
  assert.equal(safeNext("/items/Dd3iw4pubES"), "/items/Dd3iw4pubES");
  for (const bad of [undefined, "", "search", "//evil.test/x", "/\\evil.test", "https://evil.test", "javascript:alert(1)"]) {
    assert.equal(safeNext(bad), "/", String(bad));
  }
});

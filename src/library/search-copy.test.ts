import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { NO_RESULTS_HINT } from "./search-copy.ts";

describe("no-results guidance", () => {
  it("names every kind of word that finds an item: creators, captions, notes and descriptions", () => {
    for (const word of ["@name", "creator", "caption", "your note", "AI description"]) assert.ok(NO_RESULTS_HINT.includes(word), word);
  });

  it("stays one short sentence", () => {
    assert.ok(NO_RESULTS_HINT.length <= 110 && NO_RESULTS_HINT.endsWith(".") && NO_RESULTS_HINT.split(". ").length === 1);
  });
});

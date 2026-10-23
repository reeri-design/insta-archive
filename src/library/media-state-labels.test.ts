import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MEDIA_STATE_LABELS } from "./media-state-labels.ts";

describe("media state labels", () => {
  it("call a text post a text post, never missing or failed media", () => {
    for (const label of Object.values(MEDIA_STATE_LABELS.text)) {
      assert.match(label, /text post/i);
      assert.doesNotMatch(label, /unavailable|no longer|not saved|not retrieved|failed|retry/i);
    }
  });

  it("keep unavailable media reading as unavailable, wherever it is shown", () => {
    assert.deepEqual(MEDIA_STATE_LABELS.unavailable, { tile: "Media no longer available", focus: "media unavailable", details: "Media unavailable" });
    for (const where of ["tile", "focus", "details"] as const) assert.notEqual(MEDIA_STATE_LABELS.text[where], MEDIA_STATE_LABELS.unavailable[where]);
  });

  it("keep the existing wording for media not retrieved yet or failed", () => {
    assert.deepEqual(MEDIA_STATE_LABELS.pending, { tile: "Media not retrieved yet", focus: "media not saved yet", details: "Media not saved yet" });
    assert.deepEqual(MEDIA_STATE_LABELS.failed, { tile: "Media retrieval failed · will retry", focus: "media not saved yet", details: "Media not saved yet" });
  });
});

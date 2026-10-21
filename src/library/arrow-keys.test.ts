import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { arrowKeyEventOf, arrowStep, type ArrowKeyEvent } from "./arrow-keys.ts";

const key = (k: string, overrides: Partial<ArrowKeyEvent> = {}): ArrowKeyEvent => ({
  key: k, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, target: { tagName: "FIGURE" }, ...overrides,
});

describe("arrowStep", () => {
  it("steps back and forward with plain ← and → on the media area", () => {
    assert.equal(arrowStep(key("ArrowRight")), 1);
    assert.equal(arrowStep(key("ArrowLeft")), -1);
    assert.equal(arrowStep(key("ArrowRight", { target: { tagName: "BUTTON" } })), 1); // Previous / Next keep working
  });

  it("ignores other keys", () => {
    for (const k of ["ArrowUp", "ArrowDown", "Escape", "Enter", " ", "a"]) assert.equal(arrowStep(key(k)), 0, k);
  });

  it("leaves modified arrows to the browser (Alt/⌘ + arrow is history navigation)", () => {
    for (const modifier of ["altKey", "ctrlKey", "metaKey", "shiftKey"] as const) {
      assert.equal(arrowStep(key("ArrowLeft", { [modifier]: true })), 0, modifier);
    }
  });

  it("leaves arrows alone inside a video, a text field or editable text", () => {
    for (const tagName of ["VIDEO", "AUDIO", "INPUT", "TEXTAREA", "SELECT", "input"]) {
      assert.equal(arrowStep(key("ArrowRight", { target: { tagName } })), 0, tagName);
    }
    assert.equal(arrowStep(key("ArrowRight", { target: { tagName: "DIV", isContentEditable: true } })), 0);
  });

  it("still steps when the event has no target information", () => {
    assert.equal(arrowStep(key("ArrowRight", { target: null })), 1);
  });
});

describe("arrowKeyEventOf", () => {
  it("reads the key, modifiers and target of a keyboard event", () => {
    const event = { key: "ArrowLeft", altKey: true, ctrlKey: false, metaKey: false, shiftKey: false, target: { tagName: "TEXTAREA", isContentEditable: false, value: "x" } };
    assert.deepEqual(arrowKeyEventOf(event), { key: "ArrowLeft", altKey: true, ctrlKey: false, metaKey: false, shiftKey: false, target: { tagName: "TEXTAREA", isContentEditable: false } });
    assert.equal(arrowKeyEventOf({ ...event, target: null }).target, null);
  });
});

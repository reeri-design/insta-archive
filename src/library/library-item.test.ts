import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ArchiveCard } from "../archive-view/archive-view.ts";
import { excerptOf, libraryItemOf, matchHint, matchHintId, matchHintText, sourceNameOf, TEXT_LENGTH, titleOf } from "./library-item.ts";

const card = (overrides: Partial<ArchiveCard> = {}): ArchiveCard => ({
  key: "ABC123",
  href: "/items/ABC123",
  kind: "reel",
  creator: { username: "someone" },
  sources: ["saved"],
  storedMediaCount: 0,
  reviewStatus: "unorganized",
  mediaState: "pending",
  viewable: [],
  sourceUrl: "https://www.instagram.com/reel/ABC123/",
  ...overrides,
});

describe("libraryItemOf", () => {
  it("keeps a media-less item's caption (bounded) and no title", () => {
    const item = libraryItemOf(card({ caption: "word ".repeat(200) }));
    assert.ok(item.text && item.text.length <= TEXT_LENGTH + 1);
    assert.equal(item.title, undefined);
    assert.deepEqual(item.source, { name: "Instagram", handle: "@someone", url: "https://www.instagram.com/reel/ABC123/" });
    assert.equal(item.label, "Reel by @someone");
  });

  it("gives a media item identifying text from its caption, and no caption body", () => {
    const viewable = [{ mediaType: "image" as const, url: "/items/ABC123/media/x", width: 1080, height: 1350, role: "content" as const }];
    const item = libraryItemOf(card({ caption: "Altitude high. More words here #travel", viewable, preview: { mediaType: "image", url: "/x" }, mediaState: "available" }));
    assert.equal(item.title, "Altitude high.");
    assert.equal(item.text, undefined);
    assert.equal(item.matched, undefined);
  });

  it("labels search matches, keeping the item's own words apart from the AI's", () => {
    assert.equal(libraryItemOf(card({ matchedFields: ["caption", "usefulFor"] })).matched, "caption · AI: useful for");
  });
});

describe("matchHint", () => {
  it("names the caption and the user's note as they are", () => {
    assert.equal(matchHint(["caption"], false), "caption");
    assert.equal(matchHint(["note"], false), "your note");
    assert.equal(matchHint(["note", "caption"], false), "caption · your note");
  });

  it("marks tags, summary and useful-for as AI", () => {
    assert.equal(matchHint(["tags"], false), "AI: tags");
    assert.equal(matchHint(["summary"], false), "AI: summary");
    assert.equal(matchHint(["usefulFor"], false), "AI: useful for");
    assert.equal(matchHint(["usefulFor", "summary", "tags"], false), "AI: tags, summary, useful for");
  });

  it("puts the item's own fields first, then the AI's, in a fixed order whatever the match order", () => {
    // The repository reports fields in its own order (tags, creator, note, caption, summary, …).
    assert.equal(matchHint(["tags", "note", "caption", "summary"], false), "caption · your note · AI: tags, summary");
    assert.equal(matchHint(["tags", "creator"], false), "creator · AI: tags");
  });

  it("names a reviewed organization as the user's review, not the AI's", () => {
    assert.equal(matchHint(["caption", "tags"], true), "caption · your review: tags");
  });

  it("is shown in full, as text and as the tile's tooltip and description", () => {
    assert.equal(matchHintText("caption · your note · AI: tags, summary"), "matched in caption · your note · AI: tags, summary");
  });

  it("has an id unique to each tile occurrence, safe in HTML", () => {
    assert.equal(matchHintId("DemoTram09", "3"), "match-DemoTram09-3");
    assert.notEqual(matchHintId("DemoTram09", "3"), matchHintId("DemoTram09", "4"));
    assert.match(matchHintId("url:https://x.y/p?q=1", "-4:1"), /^match-[A-Za-z0-9_-]+$/);
  });

  it("gives no hint without match details", () => {
    assert.equal(matchHint(undefined, false), undefined);
    assert.equal(matchHint([], false), undefined);
    assert.equal(libraryItemOf(card({ matchedFields: [] })).matched, undefined);
    assert.equal(libraryItemOf(card()).matched, undefined);
  });
});

describe("caption helpers", () => {
  it("takes the first readable line or sentence, without trailing hashtags, never inventing", () => {
    assert.equal(titleOf("#art #paint\nAfter visiting Rajasthan, I knew I had to paint. Then more."), "After visiting Rajasthan, I knew I had to paint.");
    assert.equal(titleOf("Gently breezing #nature #slowliving"), "Gently breezing");
    assert.equal(titleOf("#only #tags"), undefined);
  });

  it("excerpts at word boundaries", () => {
    assert.equal(excerptOf("one two three", 9), "one two…");
    assert.equal(excerptOf("  short\n text ", 50), "short text");
  });

  it("names the source in human terms", () => {
    assert.equal(sourceNameOf("https://www.instagram.com/p/X/"), "Instagram");
    assert.equal(sourceNameOf("not a url"), "Original");
  });
});

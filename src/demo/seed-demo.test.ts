import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";
import type { UserId } from "../domain/archive-item.ts";
import { archiveDatabasePath, archiveMediaDir } from "../config/data-source.ts";
import { listArchiveCards } from "../archive-view/archive-view.ts";
import { libraryItemOf } from "../library/library-item.ts";
import { LocalMediaStorage } from "../media/local-media-storage.ts";
import { openDatabase } from "../persistence/sqlite/database.ts";
import { SqliteArchiveRepository } from "../persistence/sqlite/sqlite-archive-repository.ts";
import { DEMO_MEDIA_BUDGET_BYTES, DEMO_MEDIA_DIR, DEMO_THEMES, demoMediaBytes, loadDemoManifest, validateDemoManifest, type DemoItem, type DemoManifest } from "./manifest.ts";
import { searchCaseFailures } from "./search-cases.ts";
import { seedDemoArchive } from "./seed-demo.ts";

const OWNER = "local" as UserId;
const manifest = loadDemoManifest();
const byShortcode = (sc: string) => manifest.items.find((i) => i.shortcode === sc)!;

describe("the demo dataset", () => {
  test("its manifest is valid, its media within budget", () => {
    assert.deepEqual(validateDemoManifest(manifest), []);
    assert.ok(demoMediaBytes() <= DEMO_MEDIA_BUDGET_BYTES);
  });

  test("covers the agreed themes and kinds of item", () => {
    const { items } = manifest;
    assert.equal(items.length, 12);
    for (const theme of DEMO_THEMES) assert.equal(items.filter((i) => i.theme === theme).length, 2, theme);
    assert.ok(items.some((i) => i.kind === "post" && "images" in i.media), "image-only post");
    assert.ok(items.some((i) => "images" in i.media && i.kind === "carousel" && i.media.images.length >= 4), "carousel of four or more");
    assert.ok(items.some((i) => "video" in i.media), "Reel with its video kept");
    assert.ok(items.some((i) => "frames" in i.media && i.media.cover), "frames-only Reel with a cover");
    assert.ok(items.some((i) => i.source.type === "messages" && i.source.note), "DM with the owner's note");
    assert.ok(items.some((i) => i.caption === null) && items.some((i) => i.caption?.includes("#")), "with and without captions, hashtags");
    assert.deepEqual(new Set(manifest.searchCases.map((c) => c.matches)), new Set(["caption", "hashtag", "creator", "note", "ai"]));
  });

  test("validation catches what would make a bad dataset", () => {
    const broken: DemoManifest = structuredClone(manifest);
    const [first, second] = broken.items;
    second!.shortcode = first!.shortcode;
    broken.items[2]!.shortcode = "CmhJ9UlADxI"; // a real-looking shortcode
    broken.items[3]!.media = { images: [{ file: "missing.jpg", width: 1, height: 1 }] };
    const dm = broken.items.find((i) => i.source.type === "messages" && i.source.sender !== "owner")!;
    if (dm.source.type === "messages") dm.source.note = "a friend's words are not the owner's note";
    const frames = broken.items.find((i) => "frames" in i.media)!;
    if ("frames" in frames.media) {
      const frame = frames.media.frames[0]!;
      frames.media.frames = Array.from({ length: 9 }, (_, n) => ({ ...frame, timeMs: n * 1000 }));
    }
    broken.items[4]!.ai = { id: "x", fields: { tags: [], usefulFor: [], summary: "You saved this because you love denim." }, confidence: 0.5, taxonomyVersion: "v1", provider: "p", model: "m", promptVersion: "v", createdAt: manifest.seededAt };
    broken.searchCases.push({ query: "anything", matches: "caption", expect: [] });

    const errors = validateDemoManifest(broken).join("\n");
    for (const expected of ["duplicate shortcode", 'must be "Demo"', "missing media file missing.jpg", "only the owner's own share", "keeps 1–8 frames", "why the user saved", "at least one expected result"]) {
      assert.match(errors, new RegExp(expected.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    }
  });
});

describe("seeding the demo archive", () => {
  let dir: string;
  let env: Record<string, string>;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "insta-archive-demo-"));
    // A stand-in personal archive next to the demo one: it must not be touched.
    mkdirSync(join(dir, "personal", "media"), { recursive: true });
    writeFileSync(join(dir, "personal", "archive.sqlite"), "personal database bytes");
    writeFileSync(join(dir, "personal", "media", "photo.jpg"), "personal photo bytes");
    env = {
      ARCHIVE_DATA_SOURCE: "demo",
      DATABASE_PATH: join(dir, "personal", "archive.sqlite"),
      MEDIA_STORAGE_DIR: join(dir, "personal", "media"),
      DEMO_DATABASE_PATH: join(dir, "demo", "archive.sqlite"),
      DEMO_MEDIA_STORAGE_DIR: join(dir, "demo", "media"),
    };
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const withDatabase = async <T>(work: (repository: SqliteArchiveRepository) => Promise<T>): Promise<T> => {
    const db = openDatabase(archiveDatabasePath(env));
    try {
      return await work(new SqliteArchiveRepository(db));
    } finally {
      db.close();
    }
  };
  const seed = () =>
    withDatabase(async (repository) => {
      const summary = await seedDemoArchive({ repository, storage: new LocalMediaStorage(archiveMediaDir(env)), ownerId: OWNER });
      const { cards } = await listArchiveCards(repository, OWNER, { pageSize: 100 });
      // Each card by its item's shortcode (the last part of its Details link).
      return { summary, cards: cards.map((c) => ({ ...c, shortcode: c.href.split("/").pop()! })) };
    });
  const aggregate = (sc: string) =>
    withDatabase(async (repository) => {
      const item = await repository.findArchiveItemByIdentity(OWNER, { kind: "shortcode", shortcode: sc });
      return repository.getArchiveItemAggregate(item!.id);
    });

  test("fills the main archive with exactly the 12 items, each with its kind and media", async () => {
    const { summary, cards } = await seed();
    assert.equal(summary.ingestion.newItems, 12);
    assert.deepEqual(cards.map((c) => c.shortcode).sort(), manifest.items.map((i) => i.shortcode).sort());
    for (const card of cards) {
      const item = byShortcode(card.shortcode);
      assert.equal(card.kind, item.kind, card.shortcode);
      assert.equal(card.mediaState, "available", card.shortcode);
    }
    assert.equal(cards.find((c) => c.shortcode === "DemoKnit01")?.storedMediaCount, 4);
  });

  test("stores the kept video as the Reel's content, and the frames-only Reel as frames plus its cover", async () => {
    await seed();
    const kept = await aggregate("DemoClay02");
    assert.deepEqual(kept?.media.map((m) => [m.role, m.mediaType, m.retrieval.status === "stored" && m.retrieval.mimeType]), [["content", "video", "video/mp4"]]);
    const frames = await aggregate("DemoRack06");
    const roles = frames?.media.map((m) => m.role);
    assert.deepEqual([roles?.filter((r) => r === "derived_frame").length, roles?.filter((r) => r === "cover").length, roles?.includes("content")], [8, 1, false]);
    const times = frames!.media.flatMap((m) => (m.role === "derived_frame" ? [m.frameTimeMs] : []));
    assert.deepEqual(times, [...times].sort((a, b) => a - b));
    for (const m of frames!.media) {
      if (m.role === "derived_frame") assert.ok(!m.derivedFromAssetId && m.retrieval.status === "stored" && m.retrieval.derivedFrom, "a frame records the video that was not kept");
    }
  });

  test("keeps the owner's note on their DM share, and a friend's share without one", async () => {
    await seed();
    const shared = await aggregate("DemoTram09");
    const dm = shared?.sources.find((s) => s.source === "messages");
    assert.deepEqual([dm?.message?.sentByOwner, dm?.message?.threadTitle, dm?.message?.userNote], [
      true, "Trip planning", "Lisbon in May? This is the tram route up to the castle viewpoint",
    ]);
    const fromFriend = (await aggregate("DemoDisk12"))?.sources.find((s) => s.source === "messages");
    assert.deepEqual([fromFriend?.message?.sentByOwner, fromFriend?.message?.senderName, fromFriend?.message?.userNote], [false, "Sam", undefined]);
  });

  test("adds the recorded AI organizations unchanged, labelled with their provider and model", async () => {
    await seed();
    for (const item of manifest.items.filter((i) => i.ai)) {
      const [suggestion] = (await aggregate(item.shortcode))?.aiSuggestions ?? [];
      assert.deepEqual(
        [suggestion?.id, suggestion?.provider, suggestion?.model, suggestion?.promptVersion, suggestion?.fields],
        [item.ai!.id, item.ai!.provider, item.ai!.model, item.ai!.promptVersion, item.ai!.fields],
        item.shortcode,
      );
    }
  });

  test("writes only inside the demo locations; the personal archive's files are untouched", async () => {
    const before = [readFileSync(join(dir, "personal", "archive.sqlite"), "utf8"), readdirSync(join(dir, "personal", "media"))];
    const mtime = statSync(join(dir, "personal", "archive.sqlite")).mtimeMs;
    await seed();
    assert.deepEqual([readFileSync(join(dir, "personal", "archive.sqlite"), "utf8"), readdirSync(join(dir, "personal", "media"))], before);
    assert.equal(statSync(join(dir, "personal", "archive.sqlite")).mtimeMs, mtime);
    assert.ok(readdirSync(join(dir, "demo", "media"), { recursive: true }).length > 0);
  });

  test("never makes a network request", async (t) => {
    const fetch = t.mock.method(globalThis, "fetch", () => {
      throw new Error("the demo seeder must not use the network");
    });
    await seed();
    assert.equal(fetch.mock.callCount(), 0);
  });

  test("re-seeding is idempotent", async () => {
    const rows = () => {
      const db = openDatabase(archiveDatabasePath(env));
      try {
        return ["archive_items", "source_records", "original_metadata", "media_assets", "media_retrieval_requests", "ai_organizations"].map(
          (t) => (db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n,
        );
      } finally {
        db.close();
      }
    };
    const first = (await seed()).cards.map((c) => c.shortcode);
    const counts = rows();
    const second = await seed();
    assert.deepEqual(second.cards.map((c) => c.shortcode), first);
    assert.equal(second.summary.ingestion.newItems, 0);
    assert.equal(second.summary.aiOrganizationsAdded, 0);
    assert.deepEqual(rows(), counts, "nothing added twice");
  });

  test("demo items never link to an original post", async () => {
    await seed();
    const previous = process.env.ARCHIVE_DATA_SOURCE;
    process.env.ARCHIVE_DATA_SOURCE = "demo"; // as the demo server runs
    try {
      const { cards } = await withDatabase((repository) => listArchiveCards(repository, OWNER, { pageSize: 100 }));
      assert.equal(cards.length, 12);
      for (const card of cards) {
        assert.equal(card.sourceUrl, undefined);
        assert.deepEqual([libraryItemOf(card).source.url, libraryItemOf(card).source.name], [undefined, "Demo item"]);
      }
    } finally {
      if (previous === undefined) delete process.env.ARCHIVE_DATA_SOURCE;
      else process.env.ARCHIVE_DATA_SOURCE = previous;
    }
  });
});

/**
 * The shapes the larger dataset adds, on a small manifest of their own (the
 * committed dataset doesn't use them yet): an item both saved and shared in
 * two DMs, a Reel with only its cover, an item whose media is unavailable, a
 * text-only item, and original media.
 */
describe("items beyond posts, carousels and Reels with media", () => {
  const SEEDED_AT = "2026-10-20T09:00:00.000Z";
  const item = (shortcode: string, overrides: Partial<DemoItem>): DemoItem => ({
    shortcode, theme: "art", kind: "post", source: { type: "saved", at: "2026-09-01T10:00:00.000Z" },
    creator: { username: "maker" }, caption: "A caption", media: { images: [{ file: "card.jpg", width: 960, height: 960 }] }, ai: null, ...overrides,
  });
  const fixture = (): DemoManifest => ({
    version: 1, seededAt: SEEDED_AT, owner: "Demo Owner",
    items: [
      item("DemoBoth01", {
        moreSources: [
          { type: "messages", at: "2026-09-02T18:00:00.000Z", thread: "Studio", sender: "owner", with: "Ana", note: "the blue we talked about" },
          { type: "messages", at: "2026-09-05T08:30:00.000Z", thread: "Family", sender: "owner", with: "Sol", note: "for the hallway?" },
        ],
      }),
      item("DemoCover02", { kind: "reel", media: { coverOnly: { file: "cover.jpg", width: 720, height: 1280 } } }),
      item("DemoGone03", { kind: "unknown", caption: null, media: { unavailable: "deleted" } }),
      item("DemoWords04", { kind: "unknown", caption: "Rest is part of the practice.", media: { textOnly: true } }),
    ],
    searchCases: [
      { query: "hallway", matches: "note", expect: [{ shortcode: "DemoBoth01", withinTop: 1, field: "note" }], maxResults: 1 },
      { query: "practice", matches: "caption", expect: [{ shortcode: "DemoWords04", withinTop: 1 }], exclude: ["DemoBoth01"] },
      { query: "submarine", matches: "none", expect: [] },
    ],
    sources: {
      "original-card": { origin: "original", title: "Blue card", creator: "Insta Archive demo", license: "CC0 1.0", licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/", madeWith: "ffmpeg color source, 960×960, no external material" },
      "stocksnap-x": { title: "Cover", creator: "Someone", license: "CC0 1.0", licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/", landingUrl: "https://stocksnap.io/photo/x" },
    },
    files: {
      "card.jpg": { from: ["original-card"], derivation: "Made for the dataset." },
      "cover.jpg": { from: ["stocksnap-x"], derivation: "Unchanged." },
    },
  });

  let dir: string;
  let mediaDir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "insta-archive-demo-shapes-"));
    mediaDir = join(dir, "dataset-media");
    mkdirSync(mediaDir);
    copyFileSync(join(DEMO_MEDIA_DIR, "bloom08.jpg"), join(mediaDir, "card.jpg"));
    copyFileSync(join(DEMO_MEDIA_DIR, "rack06-cover.jpg"), join(mediaDir, "cover.jpg"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  test("the fixture is valid", () => {
    assert.deepEqual(validateDemoManifest(fixture(), mediaDir), []);
  });

  test("validation catches misuse of the new shapes and fields", () => {
    const broken = fixture();
    const [both, cover, gone, words] = broken.items as [DemoItem, DemoItem, DemoItem, DemoItem];
    both.moreSources!.push({ type: "saved", at: "2026-09-03T10:00:00.000Z" });
    both.moreSources!.push({ ...(both.moreSources![0] as DemoItem["source"]) });
    cover.kind = "post";
    gone.ai = { id: "x", fields: { tags: ["a"], usefulFor: [] }, confidence: 0.5, taxonomyVersion: "v1", provider: "p", model: "m", promptVersion: "v", createdAt: SEEDED_AT };
    words.caption = null;
    broken.items.push(item("DemoOdd05", { kind: "unknown" }));
    broken.items.push(item("DemoEmpty06", { moreSources: [] }));
    (broken.sources["original-card"] as { madeWith: string }).madeWith = " ";
    broken.searchCases.push(
      { query: "x", matches: "none", expect: [{ shortcode: "DemoBoth01", withinTop: 1 }] },
      { query: "y", matches: "caption", expect: [{ shortcode: "DemoBoth01", withinTop: 3 }], maxResults: 2 },
      { query: "z", matches: "caption", expect: [{ shortcode: "DemoBoth01", withinTop: 1 }], exclude: ["DemoBoth01", "DemoNope"] },
    );
    const errors = validateDemoManifest(broken, mediaDir).join("\n");
    for (const expected of [
      "saved at most once", "same DM share is listed twice", "only a Reel keeps just its cover", "without media has no AI organization",
      "text-only item needs its caption", 'only an item without media may be of kind "unknown"', "moreSources, when given",
      "original source original-card needs", 'a "none" case expects no results', "beyond maxResults", "both expected and excluded", "excludes unknown item DemoNope",
    ]) {
      assert.match(errors, new RegExp(expected.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    }
  });

  test("validation enforces the per-file limit", () => {
    writeFileSync(join(mediaDir, "card.jpg"), Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(1_000_001)]));
    assert.match(validateDemoManifest(fixture(), mediaDir).join("\n"), /card\.jpg is 1000004 bytes, over the 1000000-byte limit/);
  });

  test("seeds each shape as retrieval would record it, and the saved-and-shared item once with every context", async () => {
    const db = openDatabase(join(dir, "archive.sqlite"));
    try {
      const repository = new SqliteArchiveRepository(db);
      const seed = () => seedDemoArchive({ repository, storage: new LocalMediaStorage(join(dir, "media")), ownerId: OWNER, manifest: fixture(), mediaDir });
      const first = await seed();
      assert.equal(first.ingestion.newItems, 4);
      const get = async (shortcode: string) => {
        const found = await repository.findArchiveItemByIdentity(OWNER, { kind: "shortcode", shortcode });
        return { aggregate: (await repository.getArchiveItemAggregate(found!.id))!, request: await repository.getMediaRetrievalRequest(found!.id) };
      };

      const both = await get("DemoBoth01");
      assert.deepEqual(both.aggregate.sources.map((r) => [r.source, r.message?.threadTitle, r.message?.userNote]), [
        ["saved", undefined, undefined], ["messages", "Studio", "the blue we talked about"], ["messages", "Family", "for the hallway?"],
      ]);

      const cover = await get("DemoCover02");
      assert.deepEqual(cover.aggregate.media.map((m) => [m.role, m.mediaType, m.retrieval.status]).sort(), [["content", "video", "unavailable"], ["cover", "image", "stored"]]);
      const video = cover.aggregate.media.find((m) => m.role === "content")!.retrieval;
      assert.equal(video.status === "unavailable" && video.reason, "restricted");

      const gone = await get("DemoGone03");
      assert.deepEqual([gone.aggregate.item.kind, gone.aggregate.media.length, gone.request?.status, gone.request?.lastFailure?.code], ["unknown", 0, "unavailable", "deleted"]);
      const words = await get("DemoWords04");
      assert.deepEqual([words.aggregate.item.kind, words.aggregate.media.length, words.request?.status], ["unknown", 0, "stored"]);

      const { cards } = await listArchiveCards(repository, OWNER, { pageSize: 10 });
      const state = (sc: string) => cards.find((c) => c.href.endsWith(`/${sc}`))?.mediaState;
      assert.deepEqual(["DemoBoth01", "DemoCover02", "DemoGone03", "DemoWords04"].map(state), ["available", "available", "unavailable", "text"]);

      // The fixture's cases use maxResults, exclude and "none", checked as the committed dataset's are.
      for (const c of fixture().searchCases) assert.deepEqual(await searchCaseFailures(repository, OWNER, c), [], c.query);

      const again = await seed();
      assert.deepEqual([again.ingestion.newItems, again.aiOrganizationsAdded], [0, 0]);
      assert.equal((await get("DemoBoth01")).aggregate.sources.length, 3, "nothing added twice");
    } finally {
      db.close();
    }
  });
});

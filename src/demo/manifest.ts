/**
 * The demo dataset's manifest (src/demo/dataset/manifest.json): synthetic
 * items with CC0 media, the AI organizations recorded from one real
 * enrichment run, and the search cases the dataset must satisfy. Read and
 * checked here; seeded by seed-demo.ts. Nothing here touches the network.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { OrganizationFields, UnavailableReason } from "../domain/archive-item.ts";
import { MAX_DERIVED_FRAMES } from "../media/instagram/frame-selection.ts";

export const DEMO_DATASET_DIR = join(import.meta.dirname, "dataset");
export const DEMO_MEDIA_DIR = join(DEMO_DATASET_DIR, "media");

/** The dataset's media may not exceed this many bytes in total (the aim is about 25 MB: it lives in Git). */
export const DEMO_MEDIA_BUDGET_BYTES = 30_000_000;

/** No single image or frame may exceed this (the largest of the first 12 items is 962 KB; new ones aim for about 120 KB). */
export const DEMO_IMAGE_MAX_BYTES = 1_000_000;

/** No single video may exceed this (new ones aim for at most 600 KB). */
export const DEMO_VIDEO_MAX_BYTES = 1_500_000;

/** Demo shortcodes start with "Demo", so they can never be mistaken for real posts. */
export const DEMO_SHORTCODE = /^Demo[A-Za-z0-9]+$/;

export const DEMO_THEMES = ["crafts", "interiors", "fashion", "art", "travel", "internet"] as const;
export type DemoTheme = (typeof DEMO_THEMES)[number];

export type DemoImage = { file: string; width: number; height: number };

/** Why a post's media can no longer be obtained, as retrieval records it ("restricted" is a withheld Reel video: coverOnly). */
export type DemoUnavailableReason = Exclude<UnavailableReason, "restricted" | "unknown">;
const DEMO_UNAVAILABLE_REASONS: readonly DemoUnavailableReason[] = ["deleted", "private", "not_found"];

export type DemoMedia =
  /** A post's image or a carousel's slides, in order. */
  | { images: DemoImage[] }
  /** A Reel whose video is kept. */
  | { video: DemoImage & { durationMs: number } }
  /** A Reel kept as frames (the video is not), with the creator's cover. */
  | {
      frames: (DemoImage & { timeMs: number })[];
      cover: DemoImage;
      discardedVideo: { mimeType: string; byteLength: number; durationMs: number; width: number; height: number };
    }
  /** A Reel whose video Instagram withholds (typically licensed music): only the creator's published cover is kept. */
  | { coverOnly: DemoImage }
  /** Media that can no longer be obtained (the post was deleted or made private): nothing is stored. */
  | { unavailable: DemoUnavailableReason }
  /** Kept for its words: retrieval finished with no media to keep, so the item is shown as its caption. */
  | { textOnly: true };

export type DemoSource =
  | { type: "saved"; at: string }
  | {
      type: "messages";
      at: string;
      thread: string;
      /** "owner" when the archive's owner sent it, else the friend's name. */
      sender: string;
      /** The other person in the thread. */
      with: string;
      /** What the owner wrote alongside the share: their own context, never AI. */
      note?: string;
    };

/** An AI organization recorded from a real enrichment run of this dataset (never written by hand). */
export type DemoAiOrganization = {
  id: string;
  fields: OrganizationFields;
  confidence: number;
  taxonomyVersion: string;
  provider: string;
  model: string;
  promptVersion: string;
  createdAt: string;
};

export type DemoItem = {
  shortcode: string;
  theme: DemoTheme;
  /** "unknown" only for an item without media: the export can't tell a post from a carousel, and nothing was retrieved to say. */
  kind: "post" | "carousel" | "reel" | "unknown";
  source: DemoSource;
  /** Further contexts the same post appears in (e.g. saved, and also sent in a DM): one archive item, a source record each. */
  moreSources?: DemoSource[];
  creator: { username: string; displayName?: string };
  caption: string | null;
  media: DemoMedia;
  ai: DemoAiOrganization | null;
};

export const DEMO_SEARCH_KINDS = ["caption", "hashtag", "creator", "note", "ai", "multi", "partial", "none"] as const;

/**
 * A query and what it must find, checked by search-cases.ts against the
 * seeded dataset. The original 11 cases are pinned, unchanged, by
 * demo-search.test.ts. A case that depends on AI output (an "ai" case, or
 * any case expecting an item to be found through its AI fields) is added
 * only once that item's real AI organization is recorded here, and is
 * provisional until confirmed against it (Stage 4d): it is never written
 * from expected AI output.
 */
export type DemoSearchCase = {
  query: string;
  /**
   * What the case exercises: a field (caption … ai), several words at once
   * (multi), the start of a word (partial), or a query that finds nothing (none).
   */
  matches: (typeof DEMO_SEARCH_KINDS)[number];
  /** Items the query must return within the given rank, each optionally through the given field. Empty exactly when matches is "none". */
  expect: { shortcode: string; withinTop: number; field?: string }[];
  /** The query returns at most this many items (catches a query that suddenly matches too much). */
  maxResults?: number;
  /** Items the query must not return. */
  exclude?: string[];
};

/** An existing work the media comes from, found at its landing page. */
export type DemoExternalSource = {
  title: string;
  creator: string;
  license: string;
  licenseUrl: string;
  landingUrl: string;
  openverseId?: string;
};

/** Media made for this dataset, with nothing external in it (e.g. a card drawn with ffmpeg from invented text). */
export type DemoOriginalSource = {
  origin: "original";
  title: string;
  creator: string;
  license: string;
  licenseUrl: string;
  /** How it was made, enough to make it again. */
  madeWith: string;
};

export type DemoSourceMedia = DemoExternalSource | DemoOriginalSource;

export type DemoManifest = {
  version: 1;
  seededAt: string;
  /** The archive owner's display name in the DM threads. */
  owner: string;
  items: DemoItem[];
  searchCases: DemoSearchCase[];
  /** The original works the media comes from, by id. */
  sources: Record<string, DemoSourceMedia>;
  /** Every media file: which sources it comes from and how it was made from them. */
  files: Record<string, { from: string[]; derivation: string }>;
};

export function loadDemoManifest(dir: string = DEMO_DATASET_DIR): DemoManifest {
  return JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")) as DemoManifest;
}

/** Media files an item references, in order. */
export function filesOf(media: DemoMedia): string[] {
  if ("images" in media) return media.images.map((i) => i.file);
  if ("video" in media) return [media.video.file];
  if ("frames" in media) return [...media.frames.map((f) => f.file), media.cover.file];
  if ("coverOnly" in media) return [media.coverOnly.file];
  return [];
}

/** Whether an item has media to show (and so may carry an AI organization: items without media stay unenriched for now). */
export function hasDemoMedia(media: DemoMedia): boolean {
  return filesOf(media).length > 0;
}

/** Every context an item appears in: its source, then any more. */
export function sourcesOf(item: DemoItem): DemoSource[] {
  return [item.source, ...(item.moreSources ?? [])];
}

/** Licenses demo media may carry. */
const OPEN_LICENSES = new Set(["CC0 1.0", "Public Domain Mark 1.0"]);

/** Wording that would claim to know why the user saved something. */
const SAVE_REASON = /\b(you|you've|you're|your|user'?s?)\b[^.]{0,40}\b(saved?|saving|bookmark(ed|ing)?)\b|\bwhy (you|the user)\b/i;

const isJpeg = (bytes: Buffer) => bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
const isMp4 = (bytes: Buffer) => bytes.subarray(4, 8).toString("latin1") === "ftyp";

/**
 * Everything wrong with the manifest and its media, as messages (empty when
 * valid): identifiers, required metadata and sources, media shape and files,
 * frame limits, per-file and total size, provenance (an existing open work,
 * or original media and how it was made), AI provenance and wording, and
 * search cases.
 */
export function validateDemoManifest(manifest: DemoManifest, mediaDir: string = DEMO_MEDIA_DIR): string[] {
  const errors: string[] = [];
  const err = (where: string, message: string) => errors.push(`${where}: ${message}`);

  if (manifest.version !== 1) err("manifest", `unsupported version ${String(manifest.version)}`);
  if (Number.isNaN(Date.parse(manifest.seededAt))) err("manifest", "seededAt is not a date");
  if (!manifest.owner?.trim()) err("manifest", "owner is required");

  const shortcodes = new Set<string>();
  const referenced = new Set<string>();
  for (const item of manifest.items) {
    const where = item.shortcode || "(item without shortcode)";
    if (!DEMO_SHORTCODE.test(item.shortcode)) err(where, 'shortcode must be "Demo" followed by letters or digits');
    if (shortcodes.has(item.shortcode)) err(where, "duplicate shortcode");
    shortcodes.add(item.shortcode);
    if (!DEMO_THEMES.includes(item.theme)) err(where, `unknown theme "${String(item.theme)}"`);
    if (!item.creator?.username?.trim()) err(where, "creator username is required");
    if (item.caption !== null && !item.caption.trim()) err(where, "caption must be null or non-blank");
    if (item.moreSources !== undefined && item.moreSources.length === 0) err(where, "moreSources, when given, lists at least one source");
    const sources = sourcesOf(item);
    for (const source of sources) {
      if (Number.isNaN(Date.parse(source.at))) err(where, "source.at is not a date");
      if (source.type === "messages") {
        const { thread, sender, with: other, note } = source;
        if (!thread?.trim() || !sender?.trim() || !other?.trim()) err(where, "a DM needs thread, sender and with");
        if (note !== undefined && sender !== "owner") err(where, "only the owner's own share can carry their note");
        if (note !== undefined && !note.trim()) err(where, "note must be non-blank");
      } else if (source.type !== "saved") {
        err(where, `unknown source type "${String((source as { type: unknown }).type)}"`);
      }
    }
    if (sources.filter((s) => s.type === "saved").length > 1) err(where, "an item is saved at most once");
    const shares = sources.flatMap((s) => (s.type === "messages" ? [`${s.thread}\u0000${Date.parse(s.at)}`] : []));
    if (new Set(shares).size !== shares.length) err(where, "the same DM share is listed twice (same thread and time)");

    const { media } = item;
    const withoutMedia = "unavailable" in media || "textOnly" in media;
    if (item.kind === "unknown" && !withoutMedia) err(where, 'only an item without media may be of kind "unknown"');
    if ("images" in media) {
      if (item.kind === "reel") err(where, "a Reel has a video or frames, not images");
      if (item.kind === "post" && media.images.length !== 1) err(where, "a post has exactly one image");
      if (item.kind === "carousel" && media.images.length < 2) err(where, "a carousel has at least two slides");
    } else if ("video" in media) {
      if (item.kind !== "reel") err(where, "only a Reel has a video");
      if (!(media.video.durationMs > 0)) err(where, "the video needs its duration");
    } else if ("frames" in media) {
      if (item.kind !== "reel") err(where, "only a Reel has frames");
      const times = media.frames.map((f) => f.timeMs);
      if (media.frames.length === 0 || media.frames.length > MAX_DERIVED_FRAMES) err(where, `a Reel keeps 1–${MAX_DERIVED_FRAMES} frames`);
      if (times.some((t, i) => i > 0 && t <= times[i - 1]!)) err(where, "frame times must strictly increase");
      if (!media.cover) err(where, "a frames-only Reel needs its cover");
      if (!(media.discardedVideo?.byteLength > 0)) err(where, "a frames-only Reel records the video it came from");
    } else if ("coverOnly" in media) {
      if (item.kind !== "reel") err(where, "only a Reel keeps just its cover");
    } else if ("unavailable" in media) {
      if (item.kind !== "reel" && item.kind !== "unknown") err(where, 'an item whose media is unavailable is a Reel (by its link) or of kind "unknown"');
      if (!DEMO_UNAVAILABLE_REASONS.includes(media.unavailable)) err(where, `unavailable must be one of ${DEMO_UNAVAILABLE_REASONS.join(", ")}`);
    } else if ("textOnly" in media) {
      if (media.textOnly !== true) err(where, "textOnly must be true");
      if (item.kind !== "post" && item.kind !== "unknown") err(where, 'a text-only item is a post or of kind "unknown"');
      if (item.caption === null) err(where, "a text-only item needs its caption: the words are all it has");
    } else {
      err(where, "media must be images, a video, frames with a cover, a cover only, unavailable, or text only");
      continue;
    }
    const dimensions =
      "images" in media ? media.images
      : "video" in media ? [media.video]
      : "frames" in media ? [...media.frames, media.cover]
      : "coverOnly" in media ? [media.coverOnly]
      : [];
    if (dimensions.some((d) => !(d.width > 0 && d.height > 0))) err(where, "every media file needs its width and height");

    for (const file of filesOf(media)) {
      referenced.add(file);
      const path = join(mediaDir, file);
      if (!existsSync(path)) {
        err(where, `missing media file ${file}`);
        continue;
      }
      const head = readFileSync(path).subarray(0, 12);
      if (file.endsWith(".jpg") ? !isJpeg(head) : file.endsWith(".mp4") ? !isMp4(head) : true) {
        err(where, `${file} is not a JPEG (.jpg) or MP4 (.mp4) file`);
      }
      if ("video" in media && file === media.video.file && !file.endsWith(".mp4")) err(where, "the video must be an MP4");
      if (!("video" in media) && !file.endsWith(".jpg")) err(where, `${file}: images and frames must be JPEGs`);
      const size = statSync(path).size;
      const limit = file.endsWith(".mp4") ? DEMO_VIDEO_MAX_BYTES : DEMO_IMAGE_MAX_BYTES;
      if (size > limit) err(where, `${file} is ${size} bytes, over the ${limit}-byte limit for one file`);
    }

    if (item.ai && withoutMedia) err(where, "an item without media has no AI organization (it stays unenriched for now)");
    if (item.ai) {
      const ai = item.ai;
      for (const key of ["id", "provider", "model", "promptVersion", "taxonomyVersion"] as const) {
        if (!ai[key]?.trim()) err(where, `AI organization needs ${key}`);
      }
      if (Number.isNaN(Date.parse(ai.createdAt))) err(where, "AI organization needs createdAt");
      if (!(ai.confidence >= 0 && ai.confidence <= 1)) err(where, "AI confidence must be 0..1");
      if (!Array.isArray(ai.fields?.tags) || !Array.isArray(ai.fields?.usefulFor)) err(where, "AI fields need tags and usefulFor");
      const text = [ai.fields.summary, ai.fields.type, ai.fields.category, ...(ai.fields.tags ?? []), ...(ai.fields.usefulFor ?? [])].join(". ");
      if (SAVE_REASON.test(text)) err(where, "AI output must not claim to know why the user saved it");
    }
  }

  // Provenance: every file is accounted for, and traces to openly licensed sources.
  for (const file of referenced) {
    const record = manifest.files[file];
    if (!record) {
      err(file, "no provenance record");
      continue;
    }
    if (!record.derivation?.trim()) err(file, "provenance needs a derivation");
    if (!record.from?.length) err(file, "provenance needs at least one source");
    for (const id of record.from ?? []) {
      const source = manifest.sources[id];
      if (!source) err(file, `unknown source ${id}`);
      else if ("origin" in source) {
        if (source.origin !== "original") err(file, `source ${id} has an unknown origin "${String(source.origin)}"`);
        else if (source.license !== "CC0 1.0" || !source.licenseUrl || !source.creator?.trim() || !source.title?.trim() || !source.madeWith?.trim()) {
          err(file, `original source ${id} needs a CC0 1.0 dedication, its license URL, title, creator and how it was made`);
        }
      } else if (!OPEN_LICENSES.has(source.license) || !source.landingUrl || !source.licenseUrl || !source.creator) {
        err(file, `source ${id} needs an open license, its landing page, license URL and creator`);
      }
    }
  }
  for (const file of Object.keys(manifest.files)) if (!referenced.has(file)) err(file, "provenance for a file no item uses");
  const onDisk = existsSync(mediaDir) ? readdirSync(mediaDir).filter((f) => !f.startsWith(".")) : [];
  for (const file of onDisk) if (!referenced.has(file)) err(file, "media file no item uses");
  const total = onDisk.reduce((n, f) => n + statSync(join(mediaDir, f)).size, 0);
  if (total > DEMO_MEDIA_BUDGET_BYTES) err("media", `${total} bytes is over the ${DEMO_MEDIA_BUDGET_BYTES}-byte budget`);

  for (const [i, c] of manifest.searchCases.entries()) {
    const where = `searchCases[${i}] "${c.query}"`;
    if (!c.query?.trim()) err(where, "query is required");
    if (!DEMO_SEARCH_KINDS.includes(c.matches)) err(where, `unknown kind "${String(c.matches)}"`);
    if (c.matches === "none") {
      if (c.expect?.length) err(where, 'a "none" case expects no results');
      if (c.maxResults !== undefined && c.maxResults !== 0) err(where, 'a "none" case allows no results (maxResults 0, or leave it out)');
    } else if (!c.expect?.length) {
      err(where, "needs at least one expected result");
    }
    for (const e of c.expect ?? []) {
      if (!shortcodes.has(e.shortcode)) err(where, `expects unknown item ${e.shortcode}`);
      if (!(Number.isInteger(e.withinTop) && e.withinTop >= 1)) err(where, "withinTop must be a positive whole number");
      if (c.maxResults !== undefined && e.withinTop > c.maxResults) err(where, `withinTop ${e.withinTop} is beyond maxResults ${c.maxResults}`);
    }
    if (c.maxResults !== undefined && !(Number.isInteger(c.maxResults) && c.maxResults >= (c.expect?.length ?? 0))) {
      err(where, "maxResults must be a whole number, at least the number of expected items");
    }
    for (const sc of c.exclude ?? []) {
      if (!shortcodes.has(sc)) err(where, `excludes unknown item ${sc}`);
      if (c.expect?.some((e) => e.shortcode === sc)) err(where, `${sc} is both expected and excluded`);
    }
  }
  return errors;
}

/** The total size of the dataset's media files, in bytes. */
export function demoMediaBytes(mediaDir: string = DEMO_MEDIA_DIR): number {
  return readdirSync(mediaDir).filter((f) => !f.startsWith(".")).reduce((n, f) => n + statSync(join(mediaDir, f)).size, 0);
}

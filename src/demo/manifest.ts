/**
 * The demo dataset's manifest (src/demo/dataset/manifest.json): synthetic
 * items with CC0 media, the AI organizations recorded from one real
 * enrichment run, and the search cases the dataset must satisfy. Read and
 * checked here; seeded by seed-demo.ts. Nothing here touches the network.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { OrganizationFields } from "../domain/archive-item.ts";
import { MAX_DERIVED_FRAMES } from "../media/instagram/frame-selection.ts";

export const DEMO_DATASET_DIR = join(import.meta.dirname, "dataset");
export const DEMO_MEDIA_DIR = join(DEMO_DATASET_DIR, "media");

/** The dataset's media may not exceed this many bytes in total. */
export const DEMO_MEDIA_BUDGET_BYTES = 10_000_000;

/** Demo shortcodes start with "Demo", so they can never be mistaken for real posts. */
const DEMO_SHORTCODE = /^Demo[A-Za-z0-9]+$/;

export const DEMO_THEMES = ["crafts", "interiors", "fashion", "art", "travel", "internet"] as const;
export type DemoTheme = (typeof DEMO_THEMES)[number];

export type DemoImage = { file: string; width: number; height: number };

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
    };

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
  kind: "post" | "carousel" | "reel";
  source: DemoSource;
  creator: { username: string; displayName?: string };
  caption: string | null;
  media: DemoMedia;
  ai: DemoAiOrganization | null;
};

export type DemoSearchCase = {
  query: string;
  /** What the case exercises. */
  matches: "caption" | "hashtag" | "creator" | "note" | "ai";
  /** Items the query must return within the given rank, each optionally through the given field. */
  expect: { shortcode: string; withinTop: number; field?: string }[];
};

export type DemoSourceMedia = {
  title: string;
  creator: string;
  license: string;
  licenseUrl: string;
  landingUrl: string;
  openverseId?: string;
};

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
  return [...media.frames.map((f) => f.file), media.cover.file];
}

/** Licenses demo media may carry. */
const OPEN_LICENSES = new Set(["CC0 1.0", "Public Domain Mark 1.0"]);

/** Wording that would claim to know why the user saved something. */
const SAVE_REASON = /\b(you|you've|you're|your|user'?s?)\b[^.]{0,40}\b(saved?|saving|bookmark(ed|ing)?)\b|\bwhy (you|the user)\b/i;

const isJpeg = (bytes: Buffer) => bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
const isMp4 = (bytes: Buffer) => bytes.subarray(4, 8).toString("latin1") === "ftyp";

/**
 * Everything wrong with the manifest and its media, as messages (empty when
 * valid): identifiers, required metadata, media shape and files, frame
 * limits, provenance, the size budget, AI provenance and wording, and search
 * cases.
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
    if (Number.isNaN(Date.parse(item.source.at))) err(where, "source.at is not a date");
    if (item.source.type === "messages") {
      const { thread, sender, with: other, note } = item.source;
      if (!thread?.trim() || !sender?.trim() || !other?.trim()) err(where, "a DM needs thread, sender and with");
      if (note !== undefined && sender !== "owner") err(where, "only the owner's own share can carry their note");
      if (note !== undefined && !note.trim()) err(where, "note must be non-blank");
    } else if (item.source.type !== "saved") {
      err(where, `unknown source type "${String((item.source as { type: unknown }).type)}"`);
    }

    const { media } = item;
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
    } else {
      err(where, "media must be images, a video, or frames with a cover");
      continue;
    }
    const dimensions = "images" in media ? media.images : "video" in media ? [media.video] : [...media.frames, media.cover];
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
    }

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
      else if (!OPEN_LICENSES.has(source.license) || !source.landingUrl || !source.licenseUrl || !source.creator) {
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
    if (!["caption", "hashtag", "creator", "note", "ai"].includes(c.matches)) err(where, `unknown kind "${String(c.matches)}"`);
    if (!c.expect?.length) err(where, "needs at least one expected result");
    for (const e of c.expect ?? []) {
      if (!shortcodes.has(e.shortcode)) err(where, `expects unknown item ${e.shortcode}`);
      if (!(Number.isInteger(e.withinTop) && e.withinTop >= 1)) err(where, "withinTop must be a positive whole number");
    }
  }
  return errors;
}

/** The total size of the dataset's media files, in bytes. */
export function demoMediaBytes(mediaDir: string = DEMO_MEDIA_DIR): number {
  return readdirSync(mediaDir).filter((f) => !f.startsWith(".")).reduce((n, f) => n + statSync(join(mediaDir, f)).size, 0);
}

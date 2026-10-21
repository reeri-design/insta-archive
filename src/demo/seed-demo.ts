/**
 * Seeds the demo archive from the demo dataset (src/demo/dataset: synthetic
 * items with CC0 media; see manifest.ts). Built through the same paths as a
 * real archive: an Instagram export assembled in memory from the manifest
 * goes through the importer and ingestion, and media through MediaStorage.
 * Nothing comes from a personal archive.
 *
 * Deterministic, idempotent and offline: timestamps come from the manifest,
 * re-seeding adds nothing twice, and it never fetches anything or calls an
 * AI provider (AI organizations are recorded in the manifest).
 *
 * Writes only to the repository and media storage it is given; the CLI
 * (src/cli/seed-demo.ts) gives it the demo archive's.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type {
  AiOrganizationId,
  ArchiveItemId,
  MediaAsset,
  MediaAssetId,
  UserId,
} from "../domain/archive-item.ts";
import {
  contentAssetId,
  coverAssetId,
  newRetrievalRequest,
  recordRetrievalSuccess,
  RETRIEVAL_PRIORITY,
} from "../domain/media-retrieval.ts";
import { importInstagramExport } from "../importers/instagram/import-export.ts";
import type { ExportFile } from "../importers/instagram/types.ts";
import { persistImportResult, type IngestionSummary } from "../ingestion/instagram/ingest-export.ts";
import { storageKeyFor, type MediaStorage } from "../media/media-storage.ts";
import type { ArchiveRepository } from "../persistence/archive-repository.ts";
import { DEMO_MEDIA_DIR, loadDemoManifest, validateDemoManifest, type DemoItem, type DemoManifest } from "./manifest.ts";

export type DemoSeedSummary = {
  ingestion: IngestionSummary;
  items: number;
  /** Media files stored (including ones already there). */
  mediaFiles: number;
  /** AI organizations added by this run (recorded ones already present are skipped). */
  aiOrganizationsAdded: number;
};

export async function seedDemoArchive(options: {
  repository: ArchiveRepository;
  storage: MediaStorage;
  ownerId: UserId;
  manifest?: DemoManifest;
  mediaDir?: string;
}): Promise<DemoSeedSummary> {
  const { repository, storage, ownerId } = options;
  const manifest = options.manifest ?? loadDemoManifest();
  const mediaDir = options.mediaDir ?? DEMO_MEDIA_DIR;
  const errors = validateDemoManifest(manifest, mediaDir);
  if (errors.length > 0) throw new Error(`The demo manifest is invalid:\n  ${errors.join("\n  ")}`);

  const importOptions = { ownerId, importedAt: manifest.seededAt, exportId: "demo-dataset-v1" };
  const result = importInstagramExport(demoExportFiles(manifest), importOptions);
  // The owner's note on a DM share is their own context. The importer never
  // sets it (personal exports carry no such text on shares), so the demo adds
  // it to the parsed record before it is stored; stored records stay as they are.
  for (const item of manifest.items) {
    if (item.source.type !== "messages" || !item.source.note) continue;
    const imported = result.items.find((i) => i.item.identity.kind === "shortcode" && i.item.identity.shortcode === item.shortcode);
    for (const record of imported?.sources ?? []) {
      if (record.source === "messages") record.message = { ...record.message, userNote: item.source.note };
    }
  }
  const ingestion = await persistImportResult(repository, result, importOptions);

  let mediaFiles = 0;
  let aiOrganizationsAdded = 0;
  for (const demo of manifest.items) {
    const stored = await repository.findArchiveItemByIdentity(ownerId, { kind: "shortcode", shortcode: demo.shortcode });
    if (!stored) throw new Error(`Demo item ${demo.shortcode} was not imported`);
    // The export cannot tell a post from a carousel (as media retrieval does, the kind is filled in once).
    if (stored.kind === "unknown") {
      await repository.saveArchiveItem({ ...stored, kind: demo.kind, updatedAt: manifest.seededAt });
    } else if (stored.kind !== demo.kind) {
      throw new Error(`Demo item ${demo.shortcode} imported as a ${stored.kind}, but the manifest says ${demo.kind}`);
    }

    const assets = await storeMedia(storage, stored.id, demo, mediaDir, manifest.seededAt);
    mediaFiles += assets.length;
    await repository.saveMediaAssets(assets);
    // Marked as retrieved, so nothing ever tries to fetch these made-up posts.
    await repository.saveMediaRetrievalRequest(
      recordRetrievalSuccess(newRetrievalRequest(stored.id, RETRIEVAL_PRIORITY.normal, manifest.seededAt), manifest.seededAt),
    );

    if (demo.ai) {
      const aggregate = await repository.getArchiveItemAggregate(stored.id);
      if (!aggregate?.aiSuggestions.some((s) => s.id === demo.ai!.id)) {
        await repository.appendAiOrganization({ ...demo.ai, id: demo.ai.id as AiOrganizationId, archiveItemId: stored.id });
        aiOrganizationsAdded++;
      }
    }
  }
  return { ingestion, items: manifest.items.length, mediaFiles, aiOrganizationsAdded };
}

/** The demo items as a minimal Instagram export: saved posts, and one thread per DM conversation. */
export function demoExportFiles(manifest: DemoManifest): ExportFile[] {
  const urlOf = (item: DemoItem) => `https://www.instagram.com/${item.kind === "reel" ? "reel" : "p"}/${item.shortcode}/`;
  const seconds = (at: string) => Math.floor(Date.parse(at) / 1000);

  const saved = manifest.items
    .filter((item) => item.source.type === "saved")
    .map((item) => ({
      timestamp: seconds(item.source.at),
      media: [],
      label_values: [
        { label: "URL", value: urlOf(item), href: urlOf(item) },
        { label: "Caption", value: item.caption ?? "" },
        {
          title: "Owner",
          dict: [{
            title: "",
            dict: [
              ...(item.creator.displayName ? [{ label: "Name", value: item.creator.displayName }] : []),
              { label: "Username", value: item.creator.username },
            ],
          }],
        },
      ],
    }));

  const threads = new Map<string, { with: string; messages: unknown[] }>();
  for (const item of manifest.items) {
    if (item.source.type !== "messages") continue;
    const { thread, sender, with: other, at } = item.source;
    const entry = threads.get(thread) ?? { with: other, messages: [] };
    const fromOwner = sender === "owner";
    entry.messages.push({
      sender_name: fromOwner ? manifest.owner : sender,
      timestamp_ms: Date.parse(at),
      content: fromOwner ? "You sent an attachment." : `${sender} sent an attachment.`,
      share: { link: urlOf(item), share_text: item.caption ?? "", original_content_owner: item.creator.username },
    });
    threads.set(thread, entry);
  }
  const messages = [...threads.entries()].map(([title, thread], i) => {
    const folder = `demo_thread_${i + 1}`;
    return {
      path: `your_instagram_activity/messages/inbox/${folder}/message_1.json`,
      data: { participants: [{ name: thread.with }, { name: manifest.owner }], messages: thread.messages, title, thread_path: `inbox/${folder}` },
    };
  });

  return [{ path: "your_instagram_activity/saved/saved_posts.json", data: saved }, ...messages];
}

/** Stores an item's media files and returns their assets, in order (slides by position, frames by time). */
async function storeMedia(
  storage: MediaStorage,
  itemId: ArchiveItemId,
  demo: DemoItem,
  mediaDir: string,
  now: string,
): Promise<MediaAsset[]> {
  const put = async (id: MediaAssetId, file: string, mimeType: string) => {
    const bytes = new Uint8Array(readFileSync(join(mediaDir, file)));
    const { storageKey } = await storage.put(storageKeyFor(itemId, id, mimeType), bytes);
    return { storageKey, mimeType, retrievedAt: now, byteLength: bytes.byteLength };
  };
  const { media } = demo;
  if ("images" in media) {
    return Promise.all(media.images.map(async (image, position) => {
      const id = contentAssetId(itemId, position);
      const stored = await put(id, image.file, "image/jpeg");
      return { id, archiveItemId: itemId, mediaType: "image", role: "content", position, retrieval: { status: "stored", ...stored, width: image.width, height: image.height } } satisfies MediaAsset;
    }));
  }
  if ("video" in media) {
    const id = contentAssetId(itemId, 0);
    const { width, height, durationMs } = media.video;
    const stored = await put(id, media.video.file, "video/mp4");
    return [{ id, archiveItemId: itemId, mediaType: "video", role: "content", position: 0, retrieval: { status: "stored", ...stored, width, height, durationMs } }];
  }
  // Frames-only, as Reel retrieval stores them: frames without a source video asset, recording the video that was not kept.
  const frames = await Promise.all(media.frames.map(async (frame) => {
    const id = `${itemId}:frame:${frame.timeMs}` as MediaAssetId;
    const stored = await put(id, frame.file, "image/jpeg");
    return {
      id, archiveItemId: itemId, mediaType: "image", role: "derived_frame", frameTimeMs: frame.timeMs,
      retrieval: { status: "stored", ...stored, width: frame.width, height: frame.height, derivedFrom: media.discardedVideo },
    } satisfies MediaAsset;
  }));
  const coverId = coverAssetId(itemId);
  const cover = await put(coverId, media.cover.file, "image/jpeg");
  return [
    ...frames,
    { id: coverId, archiveItemId: itemId, mediaType: "image", role: "cover", retrieval: { status: "stored", ...cover, width: media.cover.width, height: media.cover.height } },
  ];
}

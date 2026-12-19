"use server";

import { getArchiveCard, hasMedia, listShuffledArchiveCards } from "../archive-view/archive-view.ts";
import { libraryItemOf, type LibraryItem } from "../library/library-item.ts";
import type { ShuffleRequest } from "../library/shuffle-store.ts";
import { archiveRepository, withMediaLinks } from "./archive-server.ts";
import { requireOwner } from "./auth.ts";

/**
 * Shuffle (see library/shuffle-store.ts): a fresh random selection of the main
 * archive for the canvas. Liked-only items and items without media stay out.
 * `keep` (the item in Focus) is added when the selection does not already
 * hold it.
 */
export async function shuffleLibrary(request: ShuffleRequest): Promise<LibraryItem[]> {
  const owner = await requireOwner();
  const cards = await listShuffledArchiveCards(archiveRepository(), owner, { withMedia: true });
  const keep = typeof request?.keep === "string" ? request.keep : undefined;
  const extra = keep && !cards.some((c) => c.key === keep) ? await getArchiveCard(archiveRepository(), owner, keep) : undefined;
  return withMediaLinks([...cards, ...(extra && hasMedia(extra) ? [extra] : [])]).map(libraryItemOf);
}

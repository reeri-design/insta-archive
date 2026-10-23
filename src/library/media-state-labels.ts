import type { MediaState } from "../archive-view/archive-view.ts";

/**
 * How an item without media to show says why: on its tile, in Focus's source
 * line, and on its Details page. A text post is not a failure, so it never
 * reads as missing media.
 */
export const MEDIA_STATE_LABELS: Record<Exclude<MediaState, "available">, { tile: string; focus: string; details: string }> = {
  pending: { tile: "Media not retrieved yet", focus: "media not saved yet", details: "Media not saved yet" },
  failed: { tile: "Media retrieval failed · will retry", focus: "media not saved yet", details: "Media not saved yet" },
  unavailable: { tile: "Media no longer available", focus: "media unavailable", details: "Media unavailable" },
  text: { tile: "Text post", focus: "text post", details: "Text post · no media" },
};

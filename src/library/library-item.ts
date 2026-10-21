/**
 * The library's per-item view model: what the canvas needs to draw a tile
 * and to focus it, kept lean because the whole archive is sent at once.
 * Built on the server from an ArchiveCard; pure, no Node or React APIs.
 */
import type { ArchiveCard, MediaPreview, MediaState, ViewableMedia } from "../archive-view/archive-view.ts";
import type { SearchField } from "../search/search-query.ts";
import { tileRatio } from "./library-layout.ts";

export type LibraryItem = {
  /** The item's URL key; every canvas occurrence of the item shares it. */
  key: string;
  /** The full item page (Details). */
  detailsHref: string;
  /** e.g. "Reel"; "Saved item" when unknown. */
  kindLabel: string;
  /** Accessible name, e.g. "Reel by @someone". */
  label: string;
  /** "@username", else the display name. */
  creator?: string;
  /** Media-less items: the caption, whitespace collapsed, up to TEXT_LENGTH. */
  text?: string;
  /** Media items: the caption's opening words, as identifying text (taken, never generated). */
  title?: string;
  preview?: MediaPreview;
  /** Tile height ÷ width on the canvas (see tileRatio). */
  ratio: number;
  storedMediaCount: number;
  mediaState: MediaState;
  /** Search results: where the query matched, e.g. "caption · AI: tags" (see matchHint). */
  matched?: string;
  /** What Focus can show, in order (slides, video, frames or cover). */
  media: ViewableMedia[];
  /** Where the original lives, in human terms. No url for demo items, which have no real original. */
  source: { name: string; handle?: string; url?: string };
};

/** How much caption a media-less item carries (its tile shows less). */
export const TEXT_LENGTH = 420;

export const KIND_LABELS: Record<ArchiveCard["kind"], string> = {
  post: "Post",
  carousel: "Carousel",
  reel: "Reel",
  unknown: "Saved item",
};

const FIELD_LABELS: Record<SearchField, string> = {
  tags: "tags",
  creator: "creator",
  type: "type",
  category: "category",
  summary: "summary",
  usefulFor: "useful for",
  caption: "caption",
  note: "your note",
};

/** The original post's fields and the user's own note, in the order a hint names them. */
const ORIGINAL_HINT_ORDER: readonly SearchField[] = ["caption", "note", "creator"];
/** The organization's fields (AI, or the user's review of it), in the order a hint names them. */
const ORGANIZATION_HINT_ORDER: readonly SearchField[] = ["tags", "summary", "usefulFor", "type", "category"];

/**
 * Where a search matched, keeping the item's own words apart from the
 * organization: "caption · your note · AI: tags, summary". The organization
 * is the AI's unless the user reviewed it (search then uses the review).
 * Only the given fields are named; none gives no hint.
 */
export function matchHint(fields: readonly SearchField[] | undefined, reviewed: boolean): string | undefined {
  const matched = new Set(fields);
  const original = ORIGINAL_HINT_ORDER.filter((f) => matched.has(f)).map((f) => FIELD_LABELS[f]);
  const organization = ORGANIZATION_HINT_ORDER.filter((f) => matched.has(f)).map((f) => FIELD_LABELS[f]);
  const parts = [...original, ...(organization.length > 0 ? [`${reviewed ? "your review" : "AI"}: ${organization.join(", ")}`] : [])];
  return parts.length > 0 ? parts.join(" · ") : undefined;
}

/** A tile's match hint as shown, and as its tooltip and accessible description: "matched in caption · AI: tags". */
export function matchHintText(matched: string): string {
  return `matched in ${matched}`;
}

/** The id of a tile's match hint, unique per tile occurrence (it describes that tile's link). */
export function matchHintId(key: string, occurrence: string): string {
  return `match-${`${key}-${occurrence}`.replace(/[^A-Za-z0-9_-]/g, "_")}`;
}

export function libraryItemOf(card: ArchiveCard): LibraryItem {
  const creator = card.creator?.username ? `@${card.creator.username}` : card.creator?.displayName;
  const hasMedia = card.viewable.length > 0;
  const title = hasMedia && card.caption ? titleOf(card.caption) : undefined;
  const matched = matchHint(card.matchedFields, card.reviewStatus === "reviewed");
  return {
    key: card.key,
    detailsHref: card.href,
    kindLabel: KIND_LABELS[card.kind],
    label: [KIND_LABELS[card.kind], creator && `by ${creator}`].filter(Boolean).join(" "),
    ...(creator && { creator }),
    ...(!hasMedia && card.caption && { text: excerptOf(card.caption, TEXT_LENGTH) }),
    ...(title && { title }),
    ...(card.preview && { preview: card.preview }),
    ratio: tileRatio(card),
    storedMediaCount: card.storedMediaCount,
    mediaState: card.mediaState,
    ...(matched && { matched }),
    media: card.viewable,
    source: {
      name: card.sourceUrl ? sourceNameOf(card.sourceUrl) : "Demo item",
      ...(card.creator?.username && { handle: `@${card.creator.username}` }),
      ...(card.sourceUrl && { url: card.sourceUrl }),
    },
  };
}

/** Whitespace collapsed, cut at a word boundary with an ellipsis. */
export function excerptOf(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max).replace(/\s+\S*$/, "")}…` : flat;
}

/**
 * Identifying text for a media item: the caption's first line or sentence,
 * without trailing hashtags, at most ~80 characters. Taken from the original
 * caption, never generated; undefined when nothing readable is left.
 */
export function titleOf(caption: string): string | undefined {
  const line = caption.split(/\n/).map((l) => l.trim()).find((l) => l.replace(/[#@]\S+/g, "").trim().length > 2) ?? "";
  const words = line.replace(/(\s*[#@]\S+)+\s*$/, "").trim();
  const sentence = words.match(/^.{12,}?[.!?](?=\s|$)/)?.[0] ?? words;
  return sentence.length > 2 ? excerptOf(sentence, 80) : undefined;
}

/** The source's human name from its URL, e.g. "Instagram". */
export function sourceNameOf(url: string): string {
  try {
    const host = new URL(url).hostname.replace(/^www\./, "");
    return host === "instagram.com" ? "Instagram" : host;
  } catch {
    return "Original";
  }
}

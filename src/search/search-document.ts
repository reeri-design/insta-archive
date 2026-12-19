/**
 * An item's searched text, one normalized string per field, built in
 * JavaScript so every database stores exactly the same text (SQLite and
 * Postgres can't share text normalization written in SQL).
 *
 * Repositories keep these in a search_documents table: a write that changes
 * what an item is searched by (its creator, caption, a DM note, its AI or
 * reviewed organization) drops the item's document, and the next search
 * rebuilds every missing or outdated one first. Raise SEARCH_DOCUMENT_VERSION
 * when buildSearchDocument (or searchText) changes, and all are rebuilt.
 */
import { searchText, searchTextOfList, type SearchField } from "./search-query.ts";

export const SEARCH_DOCUMENT_VERSION = 1;

/** The stored, unnormalized inputs, as the database holds them. */
export type SearchDocumentSource = {
  /** original_metadata "creator" value_json: { username?, displayName? }. */
  creatorJson?: string | null;
  /** original_metadata "caption" value_json: a JSON string. */
  captionJson?: string | null;
  /** userNote of each DM source record, in record order. */
  notes: readonly (string | null | undefined)[];
  /** fields_json of the curated organization, else of the newest AI suggestion. */
  organizationJson?: string | null;
};

export type SearchDocument = Record<SearchField, string>;

export function buildSearchDocument(source: SearchDocumentSource): SearchDocument {
  const creator = parse(source.creatorJson) as { username?: unknown; displayName?: unknown } | undefined;
  const org = (parse(source.organizationJson) ?? {}) as Record<string, unknown>;
  const notes = source.notes.filter((n): n is string => typeof n === "string");
  return {
    creator: creator ? searchText(`${text(creator.username)} ${text(creator.displayName)}`) : "",
    caption: searchText(text(parse(source.captionJson))),
    note: notes.length > 0 ? searchText(notes.join(" ")) : "",
    type: searchText(text(org.type)),
    category: searchText(text(org.category)),
    summary: searchText(text(org.summary)),
    tags: list(org.tags),
    usefulFor: list(org.usefulFor),
  };
}

function list(value: unknown): string {
  if (Array.isArray(value)) return searchTextOfList(value);
  return typeof value === "string" ? searchText(value) : "";
}

function text(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return "";
}

function parse(json: string | null | undefined): unknown {
  if (json === null || json === undefined) return undefined;
  try {
    return JSON.parse(json) as unknown;
  } catch {
    return undefined;
  }
}

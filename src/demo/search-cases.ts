/**
 * Checks a demo search case (manifest.ts, DemoSearchCase) against a seeded
 * archive: every expected item within its rank (through its field, if
 * given), no more results than maxResults, no excluded item, nothing at all
 * for a "none" case, and note and AI cases found without the caption. Used
 * for the committed dataset (demo-search.test.ts) and for test fixtures, so
 * both are held to the same rules.
 */
import type { UserId } from "../domain/archive-item.ts";
import { MAIN_ARCHIVE_SOURCES } from "../domain/archive-scope.ts";
import type { ArchiveRepository } from "../persistence/archive-repository.ts";
import type { DemoSearchCase } from "./manifest.ts";

/** More than any demo dataset holds, so maxResults, exclude and "none" see every result. */
const ALL_RESULTS = 10_000;

/** What the case got wrong, as messages (empty when it passes), with the ranking for context. */
export async function searchCaseFailures(repository: ArchiveRepository, ownerId: UserId, c: DemoSearchCase): Promise<string[]> {
  const { hits } = await repository.searchArchiveItems(ownerId, c.query, { sources: MAIN_ARCHIVE_SOURCES, limit: ALL_RESULTS });
  const ranked = hits.map((h) => (h.item.identity.kind === "shortcode" ? h.item.identity.shortcode : h.item.id));
  const failures: string[] = [];
  const fail = (message: string) => failures.push(`"${c.query}": ${message}; got ${JSON.stringify(ranked)}`);

  if (c.matches === "none" && ranked.length > 0) fail("should find nothing");
  if (c.maxResults !== undefined && ranked.length > c.maxResults) fail(`at most ${c.maxResults} results`);
  for (const excluded of c.exclude ?? []) if (ranked.includes(excluded)) fail(`${excluded} must not be found`);
  for (const expected of c.expect) {
    const rank = ranked.indexOf(expected.shortcode);
    if (rank < 0 || rank >= expected.withinTop) {
      fail(`${expected.shortcode} within the top ${expected.withinTop}`);
      continue;
    }
    const fields = hits[rank]!.matchedFields as string[];
    if (expected.field && !fields.includes(expected.field)) fail(`${expected.shortcode} matched in ${expected.field}, not ${fields.join(", ")}`);
    // AI and note cases must be found without the caption: the words are only in the AI's description or the user's note.
    if ((c.matches === "ai" || c.matches === "note") && fields.includes("caption")) fail(`${expected.shortcode} must not match through its caption`);
  }
  return failures;
}

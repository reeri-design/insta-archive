/**
 * ArchiveRepository on Postgres: the same behaviour as SqliteArchiveRepository
 * (the shared repository tests run against both), translated:
 *
 * - positional parameters, async throughout;
 * - each multi-row write runs in a transaction, or a savepoint when inside
 *   withTransaction (which hands `work` a repository bound to its connection);
 * - SQLite's rowid order is the explicit seq column;
 * - NULLs sort first in SQLite's ascending order, so the same is asked for here;
 * - search reads the stored search text (search_documents), built in
 *   JavaScript exactly as for SQLite, and scores with strpos/GREATEST where
 *   SQLite uses instr/max.
 */
import type {
  AiOrganization,
  AiOrganizationId,
  ArchiveItem,
  ArchiveItemAggregate,
  ArchiveItemId,
  ArchiveItemKind,
  Attributed,
  CuratedOrganization,
  InstagramIdentity,
  IsoDateTime,
  MediaAsset,
  MediaAssetId,
  MediaRetrieval,
  NonEmptyArray,
  OriginalMetadata,
  Provenance,
  SourceKind,
  SourceRecord,
  SourceRecordId,
  UserId,
} from "../../domain/archive-item.ts";
import type { MediaRetrievalRequest } from "../../domain/media-retrieval.ts";
import type { EnrichmentFailure } from "../../ai/enrichment-failure.ts";
import {
  CAPTIONED_TAG_PHRASE_WEIGHT,
  NON_CORROBORATING_FIELDS,
  ORGANIZATION_SEARCH_FIELDS,
  PHRASE_FIELD_WEIGHTS,
  planSearch,
  SEARCH_FIELD_WEIGHTS,
  termFieldRule,
  type MatchText,
  type PhraseField,
  type SearchField,
} from "../../search/search-query.ts";
import { buildSearchDocument, SEARCH_DOCUMENT_VERSION } from "../../search/search-document.ts";
import {
  ArchiveIdentityConflictError,
  PersistenceIntegrityError,
  type AiEnrichmentCandidate,
  type ArchiveRepository,
  type ArchiveSearchHit,
} from "../archive-repository.ts";
import type { PgDatabase, PgQueryable } from "./database.ts";

export class PostgresArchiveRepository implements ArchiveRepository {
  private readonly root: PgDatabase;
  /** Set inside withTransaction: every query goes through this connection. */
  private readonly tx: PgQueryable | undefined;
  private savepoints = 0;

  constructor(db: PgDatabase, tx?: PgQueryable) {
    this.root = db;
    this.tx = tx;
  }

  private get q(): PgQueryable {
    return this.tx ?? this.root;
  }

  async withTransaction<T>(work: (repo: ArchiveRepository) => Promise<T>): Promise<T> {
    if (this.tx) throw new PersistenceIntegrityError("withTransaction cannot be nested");
    return this.root.transaction((tx) => work(new PostgresArchiveRepository(this.root, tx)));
  }

  /** Atomic unit for one method: a transaction, or a savepoint inside withTransaction. */
  private async atomic<T>(fn: (q: PgQueryable) => Promise<T>): Promise<T> {
    if (!this.tx) return this.root.transaction(fn);
    const name = `sp_${++this.savepoints}`;
    await this.tx.query(`SAVEPOINT ${name}`);
    try {
      const result = await fn(this.tx);
      await this.tx.query(`RELEASE SAVEPOINT ${name}`);
      return result;
    } catch (error) {
      await this.tx.query(`ROLLBACK TO SAVEPOINT ${name}`);
      await this.tx.query(`RELEASE SAVEPOINT ${name}`);
      throw error;
    }
  }

  // -------------------------------------------------------------------------
  // Writes
  // -------------------------------------------------------------------------

  async saveArchiveItem(item: Omit<ArchiveItem, "original">): Promise<void> {
    const identity = identityColumns(item.identity);
    await this.atomic(async (q) => {
      const existing = (
        await q.query<ItemIdentityRow>("SELECT owner_id, identity_kind, identity_value FROM archive_items WHERE id = $1", [item.id])
      ).rows[0];
      if (existing) {
        if (
          existing.owner_id !== item.ownerId ||
          existing.identity_kind !== identity.identity_kind ||
          existing.identity_value !== identity.identity_value
        ) {
          throw new ArchiveIdentityConflictError(`Archive item ${item.id} already exists with a different owner or identity`);
        }
        await q.query("UPDATE archive_items SET kind = $2, canonical_url = $3, updated_at = $4 WHERE id = $1", [
          item.id,
          item.kind,
          item.canonicalUrl,
          item.updatedAt,
        ]);
        return;
      }
      try {
        await q.query(
          `INSERT INTO archive_items (id, owner_id, identity_kind, identity_value, kind, canonical_url, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [item.id, item.ownerId, identity.identity_kind, identity.identity_value, item.kind, item.canonicalUrl, item.createdAt, item.updatedAt],
        );
      } catch (error) {
        if (isUniqueViolation(error, "archive_items_owner_id_identity_kind_identity_value_key")) {
          throw new ArchiveIdentityConflictError(
            `Owner ${item.ownerId} already has an archive item for ${identity.identity_kind} "${identity.identity_value}"`,
          );
        }
        throw error;
      }
    });
  }

  async addSourceRecords(records: SourceRecord[]): Promise<{ inserted: number; existing: number }> {
    return this.atomic(async (q) => {
      let inserted = 0;
      let existing = 0;
      for (const r of records) {
        const { rowCount } = await q.query(
          `INSERT INTO source_records
             (id, archive_item_id, source, original_url, occurred_at, creator_json, shared_text,
              message_json, export_file, export_pointer, export_id, raw_json, imported_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
           ON CONFLICT (id) DO NOTHING`,
          [
            r.id,
            r.archiveItemId,
            r.source,
            r.originalUrl,
            r.occurredAt ?? null,
            jsonOrNull(r.creator),
            r.sharedText ?? null,
            jsonOrNull(r.message),
            r.exportLocation.file,
            r.exportLocation.pointer ?? null,
            r.exportLocation.exportId ?? null,
            JSON.stringify(r.raw ?? null),
            r.importedAt,
          ],
        );
        if (rowCount > 0) {
          inserted++;
          if (r.message) await dropSearchDocument(q, r.archiveItemId); // a DM note is searched
          continue;
        }
        const row = (await q.query<{ archive_item_id: string }>("SELECT archive_item_id FROM source_records WHERE id = $1", [r.id])).rows[0];
        if (row?.archive_item_id !== r.archiveItemId) {
          throw new PersistenceIntegrityError(`Source record ${r.id} already belongs to ${row?.archive_item_id}, not ${r.archiveItemId}`);
        }
        existing++;
      }
      return { inserted, existing };
    });
  }

  async saveOriginalMetadata(itemId: ArchiveItemId, metadata: OriginalMetadata): Promise<void> {
    const fields: [keyof OriginalMetadata, Attributed<unknown> | undefined][] = [
      ["creator", metadata.creator],
      ["caption", metadata.caption],
      ["postedAt", metadata.postedAt],
    ];
    await this.atomic(async (q) => {
      await dropSearchDocument(q, itemId);
      await q.query("DELETE FROM original_metadata WHERE archive_item_id = $1", [itemId]);
      for (const [field, attributed] of fields) {
        if (!attributed) continue;
        const p = attributed.provenance;
        await q.query(
          `INSERT INTO original_metadata
             (archive_item_id, field, value_json, provenance_from, provenance_source_record_id, provenance_retrieved_at)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [
            itemId,
            field,
            JSON.stringify(attributed.value),
            p.from,
            p.from === "export" ? p.sourceRecordId : null,
            p.from === "retrieval" ? p.retrievedAt : null,
          ],
        );
      }
    });
  }

  async saveMediaAssets(assets: MediaAsset[]): Promise<void> {
    await this.atomic((q) => writeMediaAssets(q, assets));
  }

  async replaceReelFrames(itemId: ArchiveItemId, frames: MediaAsset[]): Promise<void> {
    if (frames.some((f) => f.archiveItemId !== itemId || f.role !== "derived_frame" || f.derivedFromAssetId)) {
      throw new PersistenceIntegrityError(`Reel frames for ${itemId} must be its own derived frames without a source video`);
    }
    // One transaction: the old frames go and the new ones arrive together, or neither.
    await this.atomic(async (q) => {
      await q.query("DELETE FROM media_assets WHERE archive_item_id = $1 AND role = 'derived_frame' AND derived_from_asset_id IS NULL", [itemId]);
      await writeMediaAssets(q, frames);
    });
  }

  async listItemIdsWithReelFrames(ownerId: UserId): Promise<ArchiveItemId[]> {
    const { rows } = await this.q.query<{ id: string }>(
      `SELECT DISTINCT m.archive_item_id AS id FROM media_assets m JOIN archive_items a ON a.id = m.archive_item_id
       WHERE a.owner_id = $1 AND m.role = 'derived_frame' AND m.derived_from_asset_id IS NULL ORDER BY m.archive_item_id`,
      [ownerId],
    );
    return rows.map((r) => r.id as ArchiveItemId);
  }

  async appendAiOrganization(s: AiOrganization): Promise<void> {
    await this.atomic((q) => insertAiOrganization(q, s));
  }

  async appendAiOrganizationIfClaimed(s: AiOrganization, workerId: string): Promise<boolean> {
    return this.atomic(async (q) => {
      const row = (await q.query<{ worker_id: string }>("SELECT worker_id FROM ai_enrichment_claims WHERE archive_item_id = $1 FOR UPDATE", [s.archiveItemId])).rows[0];
      if (row?.worker_id !== workerId) return false;
      await insertAiOrganization(q, s);
      return true;
    });
  }

  async claimAiEnrichment(itemId: ArchiveItemId, claim: { workerId: string; now: IsoDateTime; expiresAt: IsoDateTime }): Promise<boolean> {
    if (!(claim.expiresAt > claim.now)) throw new Error("A claim must expire after it is made");
    // One statement, so it is atomic: insert, or take over an expired claim (or renew one's own).
    const { rowCount } = await this.q.query(
      `INSERT INTO ai_enrichment_claims (archive_item_id, worker_id, claimed_at, expires_at)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (archive_item_id) DO UPDATE SET
         worker_id = excluded.worker_id, claimed_at = excluded.claimed_at, expires_at = excluded.expires_at
       WHERE ai_enrichment_claims.expires_at <= excluded.claimed_at
          OR ai_enrichment_claims.worker_id = excluded.worker_id`,
      [itemId, claim.workerId, claim.now, claim.expiresAt],
    );
    return rowCount === 1;
  }

  async releaseAiEnrichmentClaim(itemId: ArchiveItemId, workerId: string): Promise<void> {
    await this.q.query("DELETE FROM ai_enrichment_claims WHERE archive_item_id = $1 AND worker_id = $2", [itemId, workerId]);
  }

  async recordAiEnrichmentFailure(
    f: Omit<EnrichmentFailure, "attempts" | "nextRetryAt">,
    options: { retryDelayMs: (attempts: number) => number },
  ): Promise<EnrichmentFailure> {
    // One transaction: the new count and the retry time it implies are written together.
    return this.atomic(async (q) => {
      const previous = (await q.query<{ attempts: number }>("SELECT attempts FROM ai_enrichment_failures WHERE archive_item_id = $1 FOR UPDATE", [f.itemId])).rows[0];
      const attempts = (previous?.attempts ?? 0) + 1;
      const nextRetryAt = f.category === "temporary" ? new Date(Date.parse(f.failedAt) + options.retryDelayMs(attempts)).toISOString() : undefined;
      await q.query(
        `INSERT INTO ai_enrichment_failures
           (archive_item_id, category, status_code, provider, error_code, message, failed_at, attempts, next_retry_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (archive_item_id) DO UPDATE SET
           category = excluded.category, status_code = excluded.status_code, provider = excluded.provider,
           error_code = excluded.error_code, message = excluded.message, failed_at = excluded.failed_at,
           attempts = excluded.attempts, next_retry_at = excluded.next_retry_at`,
        [f.itemId, f.category, f.statusCode ?? null, f.provider ?? null, f.errorCode, f.message, f.failedAt, attempts, nextRetryAt ?? null],
      );
      return { ...f, attempts, ...(nextRetryAt !== undefined && { nextRetryAt }) };
    });
  }

  async getAiEnrichmentFailure(itemId: ArchiveItemId): Promise<EnrichmentFailure | undefined> {
    const row = (
      await this.q.query<{
        category: EnrichmentFailure["category"]; status_code: number | null; provider: string | null; error_code: string;
        message: string; failed_at: string; attempts: number; next_retry_at: string | null;
      }>("SELECT * FROM ai_enrichment_failures WHERE archive_item_id = $1", [itemId])
    ).rows[0];
    if (!row) return undefined;
    return {
      itemId,
      category: row.category,
      ...(row.status_code !== null && { statusCode: row.status_code }),
      ...(row.provider !== null && { provider: row.provider }),
      errorCode: row.error_code,
      message: row.message,
      failedAt: row.failed_at,
      attempts: row.attempts,
      ...(row.next_retry_at !== null && { nextRetryAt: row.next_retry_at }),
    };
  }

  async clearAiEnrichmentFailure(itemId: ArchiveItemId): Promise<void> {
    await this.q.query("DELETE FROM ai_enrichment_failures WHERE archive_item_id = $1", [itemId]);
  }

  async saveCuratedOrganization(c: CuratedOrganization): Promise<void> {
    await this.atomic(async (q) => {
      await dropSearchDocument(q, c.archiveItemId);
      await q.query(
        `INSERT INTO curated_organizations
           (archive_item_id, fields_json, field_origins_json, based_on_suggestion_id, taxonomy_version, reviewed_by, reviewed_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (archive_item_id) DO UPDATE SET
           fields_json = excluded.fields_json, field_origins_json = excluded.field_origins_json,
           based_on_suggestion_id = excluded.based_on_suggestion_id, taxonomy_version = excluded.taxonomy_version,
           reviewed_by = excluded.reviewed_by, reviewed_at = excluded.reviewed_at`,
        [
          c.archiveItemId,
          JSON.stringify(c.fields),
          JSON.stringify(c.fieldOrigins),
          c.basedOnSuggestionId ?? null,
          c.taxonomyVersion,
          c.reviewedBy,
          c.reviewedAt,
        ],
      );
    });
  }

  async enqueueMediaRetrieval(request: MediaRetrievalRequest): Promise<boolean> {
    const { rowCount } = await this.q.query(
      `INSERT INTO media_retrieval_requests (${REQUEST_COLUMNS.join(", ")})
       VALUES (${REQUEST_COLUMNS.map((_, i) => `$${i + 1}`).join(", ")})
       ON CONFLICT (archive_item_id) DO NOTHING`,
      requestParams(request),
    );
    return rowCount > 0;
  }

  async saveMediaRetrievalRequest(request: MediaRetrievalRequest): Promise<void> {
    await this.q.query(
      `INSERT INTO media_retrieval_requests (${REQUEST_COLUMNS.join(", ")})
       VALUES (${REQUEST_COLUMNS.map((_, i) => `$${i + 1}`).join(", ")})
       ON CONFLICT (archive_item_id) DO UPDATE SET
         ${REQUEST_COLUMNS.filter((c) => c !== "archive_item_id" && c !== "created_at")
           .map((c) => `${c} = excluded.${c}`)
           .join(", ")}`,
      requestParams(request),
    );
  }

  async getMediaRetrievalRequest(itemId: ArchiveItemId): Promise<MediaRetrievalRequest | undefined> {
    const row = (await this.q.query<RequestRow>("SELECT * FROM media_retrieval_requests WHERE archive_item_id = $1", [itemId])).rows[0];
    return row && toRequest(row);
  }

  async listDueMediaRetrievals(
    now: string,
    limit = 100,
    options: { ownerId?: UserId; maxPriority?: number; order?: "waiting" | "newest"; sources?: readonly SourceKind[] } = {},
  ): Promise<MediaRetrievalRequest[]> {
    const order =
      options.order === "newest"
        ? `(SELECT MAX(s.occurred_at) FROM source_records s WHERE s.archive_item_id = r.archive_item_id) DESC NULLS LAST`
        : "COALESCE(r.next_attempt_at, r.created_at)";
    const { rows } = await this.q.query<RequestRow>(
      `SELECT r.* FROM media_retrieval_requests r
       JOIN archive_items i ON i.id = r.archive_item_id
       WHERE ((r.status = 'pending' AND (r.next_attempt_at IS NULL OR r.next_attempt_at <= $1))
           OR (r.status = 'failed' AND r.next_attempt_at IS NOT NULL AND r.next_attempt_at <= $1))
         AND ($3::text IS NULL OR i.owner_id = $3)
         AND ($4::int IS NULL OR r.priority <= $4)
         ${sourceFilter("r.archive_item_id", options.sources)}
       ORDER BY r.priority DESC, ${order}, r.archive_item_id
       LIMIT $2`,
      [now, limit, options.ownerId ?? null, options.maxPriority ?? null],
    );
    return rows.map(toRequest);
  }

  async listAiEnrichmentCandidates(
    ownerId: UserId,
    options: { sources?: readonly SourceKind[]; unclaimedAt?: IsoDateTime; excludeProviderRejected?: boolean; retryableAt?: IsoDateTime } = {},
  ): Promise<AiEnrichmentCandidate[]> {
    const params: unknown[] = [ownerId];
    const p = (value: unknown) => `$${params.push(value)}`;
    const { rows } = await this.q.query<{
      id: string; kind: ArchiveItemKind; sources: string | null; latest_at: string | null; creator: string | null;
      has_caption: boolean; has_media: boolean; is_new: boolean; org_prompt_version: string | null; org_created_at: string | null;
    }>(
      `SELECT i.id, i.kind,
         (SELECT string_agg(DISTINCT source, ',' ORDER BY source) FROM source_records s WHERE s.archive_item_id = i.id) AS sources,
         (SELECT MAX(occurred_at) FROM source_records s WHERE s.archive_item_id = i.id) AS latest_at,
         (SELECT value_json::jsonb ->> 'username' FROM original_metadata m WHERE m.archive_item_id = i.id AND m.field = 'creator') AS creator,
         EXISTS (SELECT 1 FROM original_metadata m WHERE m.archive_item_id = i.id AND m.field = 'caption') AS has_caption,
         EXISTS (SELECT 1 FROM media_assets a WHERE a.archive_item_id = i.id AND a.retrieval_status = 'stored') AS has_media,
         -- New: a (requested-kind) source record imported after the owner's first import.
         EXISTS (SELECT 1 FROM source_records s WHERE s.archive_item_id = i.id ${sourceKindCondition("s", options.sources)}
                   AND s.imported_at > (SELECT MIN(r.imported_at) FROM source_records r
                                        JOIN archive_items o ON o.id = r.archive_item_id WHERE o.owner_id = $1)) AS is_new,
         latest_org.prompt_version AS org_prompt_version, latest_org.created_at AS org_created_at
       FROM archive_items i
       LEFT JOIN ai_organizations latest_org ON latest_org.seq = (
         SELECT o.seq FROM ai_organizations o WHERE o.archive_item_id = i.id ORDER BY o.created_at DESC, o.seq DESC LIMIT 1)
       WHERE i.owner_id = $1
         -- Not organized yet, or media stored since the newest organization was made.
         AND (latest_org.seq IS NULL OR EXISTS (
           SELECT 1 FROM media_assets a WHERE a.archive_item_id = i.id AND a.retrieval_status = 'stored'
             AND a.retrieval_json::jsonb ->> 'retrievedAt' > latest_org.created_at))
         ${sourceFilter("i.id", options.sources)}
         ${options.unclaimedAt === undefined ? "" : `AND NOT EXISTS (SELECT 1 FROM ai_enrichment_claims c WHERE c.archive_item_id = i.id AND c.expires_at > ${p(options.unclaimedAt)})`}
         ${options.excludeProviderRejected ? "AND NOT EXISTS (SELECT 1 FROM ai_enrichment_failures f WHERE f.archive_item_id = i.id AND f.category = 'provider_rejected')" : ""}
         ${options.retryableAt === undefined ? "" : `AND NOT EXISTS (SELECT 1 FROM ai_enrichment_failures f WHERE f.archive_item_id = i.id AND f.category = 'temporary' AND f.next_retry_at > ${p(options.retryableAt)})`}
       ORDER BY latest_at DESC NULLS LAST, i.id`,
      params,
    );
    return rows.map((r) => ({
      itemId: r.id as ArchiveItemId,
      kind: r.kind,
      sources: (r.sources ? r.sources.split(",") : []) as SourceKind[],
      ...(r.latest_at !== null && { latestAt: r.latest_at }),
      ...(r.creator !== null && { creatorUsername: r.creator }),
      hasCaption: r.has_caption,
      hasStoredMedia: r.has_media,
      priority: r.is_new ? "new" : "backfill",
      ...(r.org_prompt_version !== null && r.org_created_at !== null && {
        latestOrganization: { promptVersion: r.org_prompt_version, createdAt: r.org_created_at },
      }),
    }));
  }

  async searchArchiveItems(
    ownerId: UserId,
    query: string,
    options: { sources: readonly SourceKind[]; limit?: number; offset?: number },
  ): Promise<{ total: number; hits: ArchiveSearchHit[] }> {
    const { terms, phrases } = planSearch(query);
    if (terms.length === 0) return { total: 0, hits: [] };
    await this.ensureSearchDocuments(ownerId);

    const fields = Object.keys(SEARCH_FIELD_WEIGHTS) as SearchField[];
    const params: unknown[] = [ownerId];
    const param = (text: string) => `$${params.push(text)}`;
    // matches(column, variants): 1 when any variant occurs anywhere (CJK), starts a word, or is a whole word.
    const matches = (column: string, variants: readonly MatchText[]) => {
      const one = ({ text, mode }: MatchText) => {
        const p = param(text);
        if (mode === "anywhere") return `strpos(${column}, ${p}) > 0`;
        if (mode === "prefix") return `strpos(' ' || ${column}, ' ' || ${p}) > 0`;
        return `strpos(' ' || ${column} || ' ', ' ' || ${p} || ' ') > 0`;
      };
      return `(${variants.map(one).join(" OR ")})::int`;
    };
    // Over 0/1 columns: "any of" and "how many".
    const or = (parts: string[]) => (parts.length > 0 ? `GREATEST(${parts.join(", ")})` : "0");
    const sum = (parts: string[]) => (parts.length > 0 ? parts.join(" + ") : "0");

    const termCols: string[] = [];
    const col = (i: number, f: SearchField) => `m${i}_${f.toLowerCase()}`;
    terms.forEach((term, i) => {
      for (const f of fields) if (termFieldRule(term, f)) termCols.push(`${matches(`d.${docColumn(f)}`, term.variants)} AS ${col(i, f)}`);
    });
    const phraseFields = Object.keys(PHRASE_FIELD_WEIGHTS) as PhraseField[];
    const phraseCols = phrases.flatMap((phrase, k) =>
      phraseFields.map((f) => `${matches(`d.${docColumn(f)}`, phrase.variants)} AS ph${k}_${f.toLowerCase()}`),
    );
    const has = (i: number, f: SearchField) => termFieldRule(terms[i]!, f) !== undefined;

    const score = sum(terms.map((term, i) =>
      `GREATEST(0, ${fields.filter((f) => has(i, f)).map((f) => `${num(termFieldRule(term, f)!.weight)} * ${col(i, f)}`).join(", ")})`));
    const matchedTerms = sum(terms.map((term, i) => or(fields.filter((f) => termFieldRule(term, f)?.covers).map((f) => col(i, f)))));
    const organizationTerms = sum(terms.map((_, i) => or(ORGANIZATION_SEARCH_FIELDS.filter((f) => has(i, f)).map((f) => col(i, f)))));
    const fieldHits = fields.map((f) => `${or(terms.flatMap((_, i) => (has(i, f) ? [col(i, f)] : [])))} AS hit_${f.toLowerCase()}`);
    const found = or(terms.flatMap((_, i) => fields.filter((f) => has(i, f)).map((f) => col(i, f))));
    const corroboration = sum(fields.filter((f) => !NON_CORROBORATING_FIELDS.includes(f)).map((f) =>
      or(terms.flatMap((term, i) => (term.counts && has(i, f) ? [col(i, f)] : [])))));
    const phraseWeight = (f: PhraseField) =>
      f === "tags"
        ? `(CASE WHEN m.caption = '' THEN ${num(PHRASE_FIELD_WEIGHTS.tags)} ELSE ${num(CAPTIONED_TAG_PHRASE_WEIGHT)} END)`
        : num(PHRASE_FIELD_WEIGHTS[f]);
    const phraseScore = sum(phrases.map((_, k) =>
      `GREATEST(0, ${phraseFields.map((f) => `${phraseWeight(f)} * ph${k}_${f.toLowerCase()}`).join(", ")})`));

    const { rows } = await this.q.query<{
      id: string; organization_terms: number; matched_terms: number; score: number; phrase_score: number;
    } & Record<string, unknown>>(
      `WITH scoped AS (
         SELECT i.id FROM archive_items i WHERE i.owner_id = $1 ${sourceFilter("i.id", options.sources)}
       ),
       docs AS MATERIALIZED (
         SELECT s.id, d.creator, d.caption, d.note, d.type, d.category, d.summary, d.tags, d.useful_for
         FROM scoped s JOIN search_documents d ON d.archive_item_id = s.id
       ),
       matched AS MATERIALIZED (
         SELECT d.id, d.caption, ${[...termCols, ...phraseCols].join(", ")} FROM docs d
       ),
       scored AS (
         SELECT m.id, ${found} AS found, ${organizationTerms} AS organization_terms, ${matchedTerms} AS matched_terms,
           (${score})::float8 AS score, (${phraseScore})::float8 AS phrase_score, ${corroboration} AS corroboration, ${fieldHits.join(", ")},
           (SELECT MAX(occurred_at) FROM source_records r WHERE r.archive_item_id = m.id) AS latest_at
         FROM matched m
       )
       SELECT * FROM scored WHERE found > 0
       ORDER BY matched_terms DESC, phrase_score DESC, score DESC, corroboration DESC, latest_at DESC NULLS LAST, id`,
      params,
    );

    const offset = options.offset ?? 0;
    const page = rows.slice(offset, offset + (options.limit ?? 100));
    // The page's items in two queries, not two per item.
    const itemRows = page.length > 0 ? (await this.q.query<ItemRow>("SELECT * FROM archive_items WHERE id = ANY($1)", [page.map((r) => r.id)])).rows : [];
    const itemsById = new Map((await this.toItems(itemRows)).map((item) => [item.id as string, item]));
    const hits: ArchiveSearchHit[] = [];
    for (const row of page) {
      const item = itemsById.get(row.id);
      if (!item) continue;
      hits.push({
        item,
        score: row.score,
        phraseScore: row.phrase_score,
        matchedTerms: row.matched_terms,
        organizationTerms: row.organization_terms,
        matchedFields: fields.filter((f) => row[`hit_${f.toLowerCase()}`] === 1),
      });
    }
    return { total: rows.length, hits };
  }

  /** Builds the search text of every item of the owner that has none, or an outdated one. */
  private async ensureSearchDocuments(ownerId: UserId): Promise<void> {
    const stale = (
      await this.q.query<{ id: string }>(
        `SELECT i.id FROM archive_items i LEFT JOIN search_documents d ON d.archive_item_id = i.id
         WHERE i.owner_id = $1 AND (d.archive_item_id IS NULL OR d.version <> $2)`,
        [ownerId, SEARCH_DOCUMENT_VERSION],
      )
    ).rows.map((r) => r.id);
    if (stale.length === 0) return;
    // Everything the documents are built from, in four queries for all of them.
    const [metadata, notes, organizations] = await Promise.all([
      this.q.query<{ id: string; field: string; value_json: string }>(
        "SELECT archive_item_id AS id, field, value_json FROM original_metadata WHERE archive_item_id = ANY($1) AND field IN ('creator', 'caption')",
        [stale],
      ),
      this.q.query<{ id: string; note: string | null }>(
        "SELECT archive_item_id AS id, message_json::jsonb ->> 'userNote' AS note FROM source_records WHERE archive_item_id = ANY($1) AND message_json IS NOT NULL ORDER BY seq",
        [stale],
      ),
      this.q.query<{ id: string; org: string | null }>(
        `SELECT i.id, COALESCE(
           (SELECT fields_json FROM curated_organizations c WHERE c.archive_item_id = i.id),
           (SELECT fields_json FROM ai_organizations a WHERE a.archive_item_id = i.id ORDER BY a.created_at DESC, a.id DESC LIMIT 1)) AS org
         FROM archive_items i WHERE i.id = ANY($1)`,
        [stale],
      ),
    ]);
    const meta = new Map(metadata.rows.map((r) => [`${r.id}\u0000${r.field}`, r.value_json]));
    const notesOf = Map.groupBy(notes.rows, (r) => r.id);
    const orgOf = new Map(organizations.rows.map((r) => [r.id, r.org]));
    const docs = stale.map((id) => ({
      id,
      ...buildSearchDocument({
        creatorJson: meta.get(`${id}\u0000creator`) ?? null,
        captionJson: meta.get(`${id}\u0000caption`) ?? null,
        notes: (notesOf.get(id) ?? []).map((r) => r.note),
        organizationJson: orgOf.get(id) ?? null,
      }),
    }));
    // One statement per batch of documents.
    await this.atomic(async (q) => {
      for (let start = 0; start < docs.length; start += 500) {
        const batch = docs.slice(start, start + 500);
        const values: unknown[] = [];
        const tuples = batch.map((d) => {
          const row = [d.id, SEARCH_DOCUMENT_VERSION, d.creator, d.caption, d.note, d.type, d.category, d.summary, d.tags, d.usefulFor];
          const placeholders = row.map((v) => `$${values.push(v)}`);
          return `(${placeholders.join(", ")})`;
        });
        await q.query(
          `INSERT INTO search_documents (archive_item_id, version, creator, caption, note, type, category, summary, tags, useful_for)
           VALUES ${tuples.join(", ")}
           ON CONFLICT (archive_item_id) DO UPDATE SET version = excluded.version, creator = excluded.creator, caption = excluded.caption,
             note = excluded.note, type = excluded.type, category = excluded.category, summary = excluded.summary,
             tags = excluded.tags, useful_for = excluded.useful_for`,
          values,
        );
      }
    });
  }

  async countMediaRetrievalsByStatus(
    options: { ownerId?: UserId; sources?: readonly SourceKind[] } = {},
  ): Promise<Record<MediaRetrievalRequest["status"], number>> {
    const counts = { pending: 0, stored: 0, failed: 0, unavailable: 0 };
    const { rows } = await this.q.query<{ status: keyof typeof counts; n: number }>(
      `SELECT r.status, count(*)::int AS n FROM media_retrieval_requests r
       JOIN archive_items i ON i.id = r.archive_item_id
       WHERE ($1::text IS NULL OR i.owner_id = $1) ${sourceFilter("r.archive_item_id", options.sources)}
       GROUP BY r.status`,
      [options.ownerId ?? null],
    );
    for (const row of rows) counts[row.status] = row.n;
    return counts;
  }

  // -------------------------------------------------------------------------
  // Reads
  // -------------------------------------------------------------------------

  async getArchiveItem(id: ArchiveItemId): Promise<ArchiveItem | undefined> {
    const row = (await this.q.query<ItemRow>("SELECT * FROM archive_items WHERE id = $1", [id])).rows[0];
    return row && this.toItem(row);
  }

  async getArchiveItemAggregate(id: ArchiveItemId): Promise<ArchiveItemAggregate | undefined> {
    const item = await this.getArchiveItem(id);
    if (!item) return undefined;
    const [sourceRows, mediaRows, aiRows, curatedRows] = await Promise.all([
      this.q.query<SourceRow>("SELECT * FROM source_records WHERE archive_item_id = $1 ORDER BY occurred_at IS NULL, occurred_at, id", [id]),
      this.q.query<MediaRow>(
        `SELECT * FROM media_assets WHERE archive_item_id = $1
         ORDER BY role = 'derived_frame', position NULLS FIRST, derived_from_asset_id NULLS FIRST, frame_time_ms NULLS FIRST, id`,
        [id],
      ),
      this.q.query<AiRow>("SELECT * FROM ai_organizations WHERE archive_item_id = $1 ORDER BY created_at, seq", [id]),
      this.q.query<CuratedRow>("SELECT * FROM curated_organizations WHERE archive_item_id = $1", [id]),
    ]);
    const sources = sourceRows.rows.map(toSource);
    if (sources.length === 0) throw new PersistenceIntegrityError(`Archive item ${id} has no source records`);
    const curatedRow = curatedRows.rows[0];
    return {
      item,
      sources: sources as NonEmptyArray<SourceRecord>,
      media: mediaRows.rows.map(toMedia),
      aiSuggestions: aiRows.rows.map(toAi),
      ...(curatedRow && { curated: toCurated(curatedRow) }),
    };
  }

  /** Six queries per batch of up to BATCH_SIZE items, whatever the number of items. */
  async getArchiveItemAggregates(ids: readonly ArchiveItemId[]): Promise<Map<ArchiveItemId, ArchiveItemAggregate>> {
    const aggregates = new Map<ArchiveItemId, ArchiveItemAggregate>();
    const unique = [...new Set(ids)];
    for (let start = 0; start < unique.length; start += BATCH_SIZE) {
      const batch = unique.slice(start, start + BATCH_SIZE);
      const [itemRows, sourceRows, mediaRows, aiRows, curatedRows] = await Promise.all([
        this.q.query<ItemRow>("SELECT * FROM archive_items WHERE id = ANY($1)", [batch]),
        this.q.query<SourceRow>("SELECT * FROM source_records WHERE archive_item_id = ANY($1) ORDER BY archive_item_id, occurred_at IS NULL, occurred_at, id", [batch]),
        this.q.query<MediaRow>(
          `SELECT * FROM media_assets WHERE archive_item_id = ANY($1)
           ORDER BY archive_item_id, role = 'derived_frame', position NULLS FIRST, derived_from_asset_id NULLS FIRST, frame_time_ms NULLS FIRST, id`,
          [batch],
        ),
        this.q.query<AiRow>("SELECT * FROM ai_organizations WHERE archive_item_id = ANY($1) ORDER BY archive_item_id, created_at, seq", [batch]),
        this.q.query<CuratedRow>("SELECT * FROM curated_organizations WHERE archive_item_id = ANY($1)", [batch]),
      ]);
      const items = await this.toItems(itemRows.rows);
      const sourcesOf = Map.groupBy(sourceRows.rows, (r) => r.archive_item_id);
      const mediaOf = Map.groupBy(mediaRows.rows, (r) => r.archive_item_id);
      const aiOf = Map.groupBy(aiRows.rows, (r) => r.archive_item_id);
      const curatedOf = new Map(curatedRows.rows.map((r) => [r.archive_item_id, r]));
      for (const item of items) {
        const sources = (sourcesOf.get(item.id) ?? []).map(toSource);
        if (sources.length === 0) throw new PersistenceIntegrityError(`Archive item ${item.id} has no source records`);
        const curatedRow = curatedOf.get(item.id);
        aggregates.set(item.id, {
          item,
          sources: sources as NonEmptyArray<SourceRecord>,
          media: (mediaOf.get(item.id) ?? []).map(toMedia),
          aiSuggestions: (aiOf.get(item.id) ?? []).map(toAi),
          ...(curatedRow && { curated: toCurated(curatedRow) }),
        });
      }
    }
    return aggregates;
  }

  async getMediaRetrievalRequests(itemIds: readonly ArchiveItemId[]): Promise<Map<ArchiveItemId, MediaRetrievalRequest>> {
    const requests = new Map<ArchiveItemId, MediaRetrievalRequest>();
    const unique = [...new Set(itemIds)];
    for (let start = 0; start < unique.length; start += BATCH_SIZE) {
      const { rows } = await this.q.query<RequestRow>("SELECT * FROM media_retrieval_requests WHERE archive_item_id = ANY($1)", [unique.slice(start, start + BATCH_SIZE)]);
      for (const row of rows) requests.set(row.archive_item_id as ArchiveItemId, toRequest(row));
    }
    return requests;
  }

  async findArchiveItemByIdentity(ownerId: UserId, identity: InstagramIdentity): Promise<ArchiveItem | undefined> {
    const { identity_kind, identity_value } = identityColumns(identity);
    const row = (
      await this.q.query<ItemRow>("SELECT * FROM archive_items WHERE owner_id = $1 AND identity_kind = $2 AND identity_value = $3", [
        ownerId,
        identity_kind,
        identity_value,
      ])
    ).rows[0];
    return row && this.toItem(row);
  }

  async listArchiveItems(
    ownerId: UserId,
    page: { limit?: number; offset?: number; order?: "created" | "recent"; sources?: readonly SourceKind[] } = {},
  ): Promise<ArchiveItem[]> {
    const orderBy =
      page.order === "recent"
        ? `(SELECT MAX(occurred_at) FROM source_records s WHERE s.archive_item_id = archive_items.id) DESC NULLS LAST, id`
        : "created_at DESC, id";
    const { rows } = await this.q.query<ItemRow>(
      `SELECT * FROM archive_items WHERE owner_id = $1 ${sourceFilter("archive_items.id", page.sources)}
       ORDER BY ${orderBy} LIMIT $2 OFFSET $3`,
      [ownerId, page.limit ?? 100, page.offset ?? 0],
    );
    return this.toItems(rows);
  }

  async listArchiveItemIds(ownerId: UserId, options: { sources?: readonly SourceKind[] } = {}): Promise<ArchiveItemId[]> {
    const { rows } = await this.q.query<{ id: string }>(
      `SELECT id FROM archive_items WHERE owner_id = $1 ${sourceFilter("archive_items.id", options.sources)} ORDER BY id`,
      [ownerId],
    );
    return rows.map((r) => r.id as ArchiveItemId);
  }

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------

  private async toItem(row: ItemRow): Promise<ArchiveItem> {
    return (await this.toItems([row]))[0]!;
  }

  /** Items with their original metadata, in one query for all of them. */
  private async toItems(rows: ItemRow[]): Promise<ArchiveItem[]> {
    if (rows.length === 0) return [];
    const { rows: metadataRows } = await this.q.query<MetadataRow & { archive_item_id: string }>(
      "SELECT * FROM original_metadata WHERE archive_item_id = ANY($1)",
      [rows.map((r) => r.id)],
    );
    const metadataOf = Map.groupBy(metadataRows, (m) => m.archive_item_id);
    return rows.map((row) => {
      const original: OriginalMetadata = {};
      for (const m of metadataOf.get(row.id) ?? []) {
        const provenance: Provenance =
          m.provenance_from === "export"
            ? { from: "export", sourceRecordId: m.provenance_source_record_id as SourceRecordId }
            : { from: "retrieval", retrievedAt: m.provenance_retrieved_at as string };
        (original as Record<string, Attributed<unknown>>)[m.field] = { value: JSON.parse(m.value_json) as unknown, provenance };
      }
      return {
        id: row.id as ArchiveItemId,
        ownerId: row.owner_id as UserId,
        identity:
          row.identity_kind === "shortcode"
            ? { kind: "shortcode", shortcode: row.identity_value }
            : { kind: "url", normalizedUrl: row.identity_value },
        kind: row.kind,
        canonicalUrl: row.canonical_url,
        original,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      };
    });
  }
}

// ---------------------------------------------------------------------------
// Statements shared by several methods
// ---------------------------------------------------------------------------

async function dropSearchDocument(q: PgQueryable, itemId: string): Promise<void> {
  await q.query("DELETE FROM search_documents WHERE archive_item_id = $1", [itemId]);
}

async function writeMediaAssets(q: PgQueryable, assets: MediaAsset[]): Promise<void> {
  // Content first, so frames in the same batch can reference their video.
  const ordered = [...assets].sort((a, b) => Number(a.role === "derived_frame") - Number(b.role === "derived_frame"));
  for (const asset of ordered) {
    const { rowCount } = await q.query(
      `INSERT INTO media_assets
         (id, archive_item_id, role, media_type, position, derived_from_asset_id, frame_time_ms, retrieval_status, retrieval_json)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (id) DO UPDATE SET
         role = excluded.role, media_type = excluded.media_type, position = excluded.position,
         derived_from_asset_id = excluded.derived_from_asset_id, frame_time_ms = excluded.frame_time_ms,
         retrieval_status = excluded.retrieval_status, retrieval_json = excluded.retrieval_json
       WHERE media_assets.archive_item_id = excluded.archive_item_id`,
      [
        asset.id,
        asset.archiveItemId,
        asset.role,
        asset.mediaType,
        asset.role === "content" ? asset.position : null,
        asset.role === "derived_frame" ? (asset.derivedFromAssetId ?? null) : null,
        asset.role === "derived_frame" ? asset.frameTimeMs : null,
        asset.retrieval.status,
        JSON.stringify(asset.retrieval),
      ],
    );
    if (rowCount === 0) throw new PersistenceIntegrityError(`Media asset ${asset.id} already belongs to another archive item`);
  }
}

async function insertAiOrganization(q: PgQueryable, s: AiOrganization): Promise<void> {
  await dropSearchDocument(q, s.archiveItemId);
  try {
    await q.query(
      `INSERT INTO ai_organizations
         (id, archive_item_id, fields_json, confidence, taxonomy_version, provider, model, prompt_version, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [s.id, s.archiveItemId, JSON.stringify(s.fields), s.confidence, s.taxonomyVersion, s.provider, s.model, s.promptVersion, s.createdAt],
    );
  } catch (error) {
    if (isUniqueViolation(error, "ai_organizations_pkey")) {
      throw new PersistenceIntegrityError(`AI organization ${s.id} already exists; suggestions are append-only`);
    }
    throw error;
  }
}

// ---------------------------------------------------------------------------
// Row shapes and mapping (as in the SQLite repository)
// ---------------------------------------------------------------------------

type ItemIdentityRow = { owner_id: string; identity_kind: string; identity_value: string };
type ItemRow = ItemIdentityRow & { id: string; kind: ArchiveItemKind; canonical_url: string; created_at: string; updated_at: string };
type MetadataRow = {
  field: keyof OriginalMetadata;
  value_json: string;
  provenance_from: "export" | "retrieval";
  provenance_source_record_id: string | null;
  provenance_retrieved_at: string | null;
};
type SourceRow = {
  id: string; archive_item_id: string; source: SourceKind; original_url: string; occurred_at: string | null;
  creator_json: string | null; shared_text: string | null; message_json: string | null; export_file: string;
  export_pointer: string | null; export_id: string | null; raw_json: string; imported_at: string;
};
type MediaRow = {
  id: string; archive_item_id: string; role: MediaAsset["role"]; media_type: MediaAsset["mediaType"]; position: number | null;
  derived_from_asset_id: string | null; frame_time_ms: number | null; retrieval_json: string;
};
type AiRow = {
  id: string; archive_item_id: string; fields_json: string; confidence: number; taxonomy_version: string; provider: string;
  model: string; prompt_version: string; created_at: string;
};
type CuratedRow = {
  archive_item_id: string; fields_json: string; field_origins_json: string; based_on_suggestion_id: string | null;
  taxonomy_version: string; reviewed_by: string; reviewed_at: string;
};
type RequestRow = {
  archive_item_id: string; priority: number; status: MediaRetrievalRequest["status"]; attempts: number;
  last_attempt_at: string | null; next_attempt_at: string | null; failure_json: string | null; created_at: string; updated_at: string;
};

function toSource(row: SourceRow): SourceRecord {
  return {
    id: row.id as SourceRecordId,
    archiveItemId: row.archive_item_id as ArchiveItemId,
    source: row.source,
    originalUrl: row.original_url,
    ...(row.occurred_at !== null && { occurredAt: row.occurred_at }),
    ...(row.creator_json !== null && { creator: JSON.parse(row.creator_json) }),
    ...(row.shared_text !== null && { sharedText: row.shared_text }),
    ...(row.message_json !== null && { message: JSON.parse(row.message_json) }),
    exportLocation: {
      file: row.export_file,
      ...(row.export_pointer !== null && { pointer: row.export_pointer }),
      ...(row.export_id !== null && { exportId: row.export_id }),
    },
    raw: JSON.parse(row.raw_json),
    importedAt: row.imported_at,
  };
}

function toMedia(row: MediaRow): MediaAsset {
  const base = {
    id: row.id as MediaAssetId,
    archiveItemId: row.archive_item_id as ArchiveItemId,
    mediaType: row.media_type,
    retrieval: JSON.parse(row.retrieval_json) as MediaRetrieval,
  };
  if (row.role === "cover") return { ...base, mediaType: "image", role: "cover" };
  return row.role === "content"
    ? { ...base, role: "content", position: row.position as number }
    : {
        ...base,
        role: "derived_frame",
        ...(row.derived_from_asset_id !== null && { derivedFromAssetId: row.derived_from_asset_id as MediaAssetId }),
        frameTimeMs: row.frame_time_ms as number,
      };
}

function toAi(row: AiRow): AiOrganization {
  return {
    id: row.id as AiOrganizationId,
    archiveItemId: row.archive_item_id as ArchiveItemId,
    fields: JSON.parse(row.fields_json),
    confidence: row.confidence,
    taxonomyVersion: row.taxonomy_version,
    provider: row.provider,
    model: row.model,
    promptVersion: row.prompt_version,
    createdAt: row.created_at,
  };
}

function toCurated(row: CuratedRow): CuratedOrganization {
  return {
    archiveItemId: row.archive_item_id as ArchiveItemId,
    fields: JSON.parse(row.fields_json),
    fieldOrigins: JSON.parse(row.field_origins_json),
    ...(row.based_on_suggestion_id !== null && { basedOnSuggestionId: row.based_on_suggestion_id as AiOrganizationId }),
    taxonomyVersion: row.taxonomy_version,
    reviewedBy: row.reviewed_by as UserId,
    reviewedAt: row.reviewed_at,
  };
}

const REQUEST_COLUMNS = [
  "archive_item_id", "priority", "status", "attempts", "last_attempt_at", "next_attempt_at", "failure_code", "failure_json", "created_at", "updated_at",
] as const;

function requestParams(r: MediaRetrievalRequest): unknown[] {
  return [
    r.archiveItemId,
    r.priority,
    r.status,
    r.attempts,
    r.lastAttemptAt ?? null,
    r.nextAttemptAt ?? null,
    r.lastFailure?.code ?? null,
    jsonOrNull(r.lastFailure),
    r.createdAt,
    r.updatedAt,
  ];
}

function toRequest(row: RequestRow): MediaRetrievalRequest {
  return {
    archiveItemId: row.archive_item_id as ArchiveItemId,
    priority: row.priority,
    status: row.status,
    attempts: row.attempts,
    ...(row.last_attempt_at !== null && { lastAttemptAt: row.last_attempt_at }),
    ...(row.next_attempt_at !== null && { nextAttemptAt: row.next_attempt_at }),
    ...(row.failure_json !== null && { lastFailure: JSON.parse(row.failure_json) }),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function identityColumns(identity: InstagramIdentity) {
  return identity.kind === "shortcode"
    ? { identity_kind: "shortcode", identity_value: identity.shortcode }
    : { identity_kind: "url", identity_value: identity.normalizedUrl };
}

function jsonOrNull(value: unknown): string | null {
  return value === undefined ? null : JSON.stringify(value);
}

/** A weight as a float8 literal, so scores add up in floating point exactly as SQLite's REAL arithmetic does. */
function num(weight: number): string {
  return `${weight}::float8`;
}

/** The column holding a search field in search_documents. */
function docColumn(field: SearchField): string {
  return field === "usefulFor" ? "useful_for" : field;
}

function isUniqueViolation(error: unknown, constraint: string): boolean {
  if (!(error instanceof Error)) return false;
  const e = error as Error & { code?: string; constraint?: string };
  return e.code === "23505" && (e.constraint === constraint || e.message.includes(constraint));
}

/** Items per batch in the many-item reads. */
const BATCH_SIZE = 1000;

const SOURCE_KINDS: readonly SourceKind[] = ["messages", "saved", "liked"];

/** "AND the item has a source record of one of these kinds" (see the SQLite repository); kinds are checked first. */
function sourceFilter(itemIdColumn: string, sources: readonly SourceKind[] | undefined): string {
  if (!sources) return "";
  return `AND EXISTS (SELECT 1 FROM source_records sf WHERE sf.archive_item_id = ${itemIdColumn} ${sourceKindCondition("sf", sources)})`;
}

function sourceKindCondition(alias: string, sources: readonly SourceKind[] | undefined): string {
  if (!sources) return "";
  for (const kind of sources) if (!SOURCE_KINDS.includes(kind)) throw new Error(`Unknown source kind: ${String(kind)}`);
  if (sources.length === 0) return "AND false";
  return `AND ${alias}.source IN (${sources.map((kind) => `'${kind}'`).join(", ")})`;
}

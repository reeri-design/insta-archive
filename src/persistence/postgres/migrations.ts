/**
 * The Postgres schema, as ordered migrations (applied by migrate() in
 * database.ts, recorded in schema_migrations). Never edit a released one;
 * append. Migration 1 is the SQLite schema as of its migration 9
 * (src/persistence/sqlite/migrations.ts), translated:
 *
 * - Text columns use COLLATE "C" (byte order), as SQLite compares text, so
 *   "ORDER BY id" and timestamp order are the same on both databases.
 * - JSON stays in TEXT columns, checked by casting to jsonb.
 * - SQLite's implicit rowid gives insertion order; here ai_organizations and
 *   source_records have an explicit seq for it.
 * - ai_organizations stays immutable through a trigger.
 */
export const POSTGRES_MIGRATIONS: readonly string[] = [
  /* 1: the full schema */ `
  CREATE TABLE archive_items (
    id              TEXT COLLATE "C" PRIMARY KEY,
    owner_id        TEXT COLLATE "C" NOT NULL,
    identity_kind   TEXT COLLATE "C" NOT NULL CHECK (identity_kind IN ('shortcode', 'url')),
    identity_value  TEXT COLLATE "C" NOT NULL,
    kind            TEXT COLLATE "C" NOT NULL CHECK (kind IN ('post', 'reel', 'carousel', 'unknown')),
    canonical_url   TEXT COLLATE "C" NOT NULL,
    created_at      TEXT COLLATE "C" NOT NULL,
    updated_at      TEXT COLLATE "C" NOT NULL,
    UNIQUE (owner_id, identity_kind, identity_value)
  );
  CREATE INDEX archive_items_owner_created ON archive_items (owner_id, created_at DESC, id);

  CREATE TABLE source_records (
    seq              BIGSERIAL,
    id               TEXT COLLATE "C" PRIMARY KEY,
    archive_item_id  TEXT COLLATE "C" NOT NULL REFERENCES archive_items (id),
    source           TEXT COLLATE "C" NOT NULL CHECK (source IN ('messages', 'saved', 'liked')),
    original_url     TEXT COLLATE "C" NOT NULL,
    occurred_at      TEXT COLLATE "C",
    creator_json     TEXT CHECK (creator_json IS NULL OR creator_json::jsonb IS NOT NULL),
    shared_text      TEXT,
    message_json     TEXT CHECK (message_json IS NULL OR message_json::jsonb IS NOT NULL),
    export_file      TEXT COLLATE "C" NOT NULL,
    export_pointer   TEXT COLLATE "C",
    export_id        TEXT COLLATE "C",
    raw_json         TEXT NOT NULL CHECK (raw_json::jsonb IS NOT NULL),
    imported_at      TEXT COLLATE "C" NOT NULL,
    CHECK (message_json IS NULL OR source = 'messages'),
    UNIQUE (id, archive_item_id)
  );
  CREATE INDEX source_records_item ON source_records (archive_item_id, occurred_at);
  CREATE INDEX source_records_export ON source_records (export_id, export_file);

  CREATE TABLE original_metadata (
    archive_item_id              TEXT COLLATE "C" NOT NULL REFERENCES archive_items (id),
    field                        TEXT COLLATE "C" NOT NULL CHECK (field IN ('creator', 'caption', 'postedAt')),
    value_json                   TEXT NOT NULL CHECK (value_json::jsonb IS NOT NULL),
    provenance_from              TEXT COLLATE "C" NOT NULL CHECK (provenance_from IN ('export', 'retrieval')),
    provenance_source_record_id  TEXT COLLATE "C",
    provenance_retrieved_at      TEXT COLLATE "C",
    PRIMARY KEY (archive_item_id, field),
    FOREIGN KEY (provenance_source_record_id, archive_item_id) REFERENCES source_records (id, archive_item_id),
    CHECK (
      (provenance_from = 'export' AND provenance_source_record_id IS NOT NULL AND provenance_retrieved_at IS NULL)
      OR (provenance_from = 'retrieval' AND provenance_retrieved_at IS NOT NULL AND provenance_source_record_id IS NULL)
    )
  );

  CREATE TABLE media_assets (
    id                     TEXT COLLATE "C" PRIMARY KEY,
    archive_item_id        TEXT COLLATE "C" NOT NULL REFERENCES archive_items (id),
    role                   TEXT COLLATE "C" NOT NULL CHECK (role IN ('content', 'derived_frame', 'cover')),
    media_type             TEXT COLLATE "C" NOT NULL CHECK (media_type IN ('image', 'video')),
    position               INTEGER,
    derived_from_asset_id  TEXT COLLATE "C",
    frame_time_ms          INTEGER,
    retrieval_status       TEXT COLLATE "C" NOT NULL CHECK (retrieval_status IN ('pending', 'stored', 'failed', 'unavailable')),
    retrieval_json         TEXT NOT NULL CHECK (retrieval_json::jsonb IS NOT NULL),
    UNIQUE (id, archive_item_id),
    FOREIGN KEY (derived_from_asset_id, archive_item_id) REFERENCES media_assets (id, archive_item_id),
    CHECK (
      (role = 'content' AND position IS NOT NULL AND position >= 0 AND derived_from_asset_id IS NULL AND frame_time_ms IS NULL)
      OR (role = 'derived_frame' AND position IS NULL AND frame_time_ms IS NOT NULL AND frame_time_ms >= 0)
      OR (role = 'cover' AND media_type = 'image' AND position IS NULL AND derived_from_asset_id IS NULL AND frame_time_ms IS NULL)
    ),
    CHECK (retrieval_json::jsonb ->> 'status' = retrieval_status)
  );
  CREATE UNIQUE INDEX media_assets_content_position ON media_assets (archive_item_id, position) WHERE role = 'content';
  CREATE UNIQUE INDEX media_assets_cover ON media_assets (archive_item_id) WHERE role = 'cover';
  CREATE INDEX media_assets_retrieval_status ON media_assets (retrieval_status);

  CREATE TABLE ai_organizations (
    seq               BIGSERIAL,
    id                TEXT COLLATE "C" PRIMARY KEY,
    archive_item_id   TEXT COLLATE "C" NOT NULL REFERENCES archive_items (id),
    fields_json       TEXT NOT NULL CHECK (fields_json::jsonb IS NOT NULL),
    confidence        DOUBLE PRECISION NOT NULL CHECK (confidence >= 0 AND confidence <= 1),
    taxonomy_version  TEXT COLLATE "C" NOT NULL,
    provider          TEXT COLLATE "C" NOT NULL,
    model             TEXT COLLATE "C" NOT NULL,
    prompt_version    TEXT COLLATE "C" NOT NULL,
    created_at        TEXT COLLATE "C" NOT NULL,
    UNIQUE (id, archive_item_id)
  );
  CREATE INDEX ai_organizations_item ON ai_organizations (archive_item_id, created_at);

  CREATE FUNCTION ai_organizations_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    RAISE EXCEPTION 'ai_organizations rows are immutable';
  END;
  $$;
  CREATE TRIGGER ai_organizations_immutable BEFORE UPDATE ON ai_organizations
    FOR EACH ROW EXECUTE FUNCTION ai_organizations_immutable();

  CREATE TABLE curated_organizations (
    archive_item_id         TEXT COLLATE "C" PRIMARY KEY REFERENCES archive_items (id),
    fields_json             TEXT NOT NULL CHECK (fields_json::jsonb IS NOT NULL),
    field_origins_json      TEXT NOT NULL CHECK (field_origins_json::jsonb IS NOT NULL),
    based_on_suggestion_id  TEXT COLLATE "C",
    taxonomy_version        TEXT COLLATE "C" NOT NULL,
    reviewed_by             TEXT COLLATE "C" NOT NULL,
    reviewed_at             TEXT COLLATE "C" NOT NULL,
    FOREIGN KEY (based_on_suggestion_id, archive_item_id) REFERENCES ai_organizations (id, archive_item_id)
  );

  CREATE TABLE media_retrieval_requests (
    archive_item_id  TEXT COLLATE "C" PRIMARY KEY REFERENCES archive_items (id),
    priority         INTEGER NOT NULL,
    status           TEXT COLLATE "C" NOT NULL CHECK (status IN ('pending', 'stored', 'failed', 'unavailable')),
    attempts         INTEGER NOT NULL CHECK (attempts >= 0),
    last_attempt_at  TEXT COLLATE "C",
    next_attempt_at  TEXT COLLATE "C",
    failure_code     TEXT COLLATE "C",
    failure_json     TEXT CHECK (failure_json IS NULL OR failure_json::jsonb IS NOT NULL),
    created_at       TEXT COLLATE "C" NOT NULL,
    updated_at       TEXT COLLATE "C" NOT NULL,
    CHECK ((failure_code IS NULL) = (failure_json IS NULL)),
    CHECK (failure_json IS NULL OR failure_json::jsonb ->> 'code' = failure_code),
    CHECK (status <> 'failed' OR failure_json::jsonb ->> 'kind' = 'temporary'),
    CHECK (status <> 'unavailable' OR failure_json::jsonb ->> 'kind' = 'unavailable'),
    CHECK (status IN ('pending', 'failed') OR next_attempt_at IS NULL)
  );
  CREATE INDEX media_retrieval_requests_queue ON media_retrieval_requests (status, priority DESC, next_attempt_at, created_at);

  CREATE TABLE ai_enrichment_claims (
    archive_item_id  TEXT COLLATE "C" PRIMARY KEY REFERENCES archive_items (id),
    worker_id        TEXT COLLATE "C" NOT NULL,
    claimed_at       TEXT COLLATE "C" NOT NULL,
    expires_at       TEXT COLLATE "C" NOT NULL,
    CHECK (expires_at > claimed_at)
  );
  CREATE INDEX ai_enrichment_claims_expiry ON ai_enrichment_claims (expires_at);

  CREATE TABLE ai_enrichment_failures (
    archive_item_id  TEXT COLLATE "C" PRIMARY KEY REFERENCES archive_items (id),
    category         TEXT COLLATE "C" NOT NULL CHECK (category IN ('provider_rejected', 'temporary', 'unknown')),
    status_code      INTEGER,
    provider         TEXT COLLATE "C",
    error_code       TEXT COLLATE "C" NOT NULL,
    message          TEXT NOT NULL,
    failed_at        TEXT COLLATE "C" NOT NULL,
    attempts         INTEGER NOT NULL CHECK (attempts >= 1),
    next_retry_at    TEXT COLLATE "C"
  );
  CREATE INDEX ai_enrichment_failures_category ON ai_enrichment_failures (category);

  CREATE TABLE users (
    id          TEXT COLLATE "C" PRIMARY KEY,
    email       TEXT COLLATE "C" NOT NULL UNIQUE,
    is_admin    BOOLEAN NOT NULL DEFAULT FALSE,
    created_at  TEXT COLLATE "C" NOT NULL
  );

  CREATE TABLE sign_in_links (
    token_hash   TEXT COLLATE "C" PRIMARY KEY,
    email        TEXT COLLATE "C" NOT NULL,
    invite_hash  TEXT COLLATE "C",
    created_at   TEXT COLLATE "C" NOT NULL,
    expires_at   TEXT COLLATE "C" NOT NULL,
    used_at      TEXT COLLATE "C",
    CHECK (expires_at > created_at)
  );
  CREATE INDEX sign_in_links_email_created ON sign_in_links (email, created_at);

  CREATE TABLE sessions (
    token_hash  TEXT COLLATE "C" PRIMARY KEY,
    user_id     TEXT COLLATE "C" NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    created_at  TEXT COLLATE "C" NOT NULL,
    expires_at  TEXT COLLATE "C" NOT NULL,
    CHECK (expires_at > created_at)
  );
  CREATE INDEX sessions_user ON sessions (user_id);

  CREATE TABLE invites (
    code_hash   TEXT COLLATE "C" PRIMARY KEY,
    created_by  TEXT COLLATE "C" NOT NULL REFERENCES users (id),
    created_at  TEXT COLLATE "C" NOT NULL,
    expires_at  TEXT COLLATE "C" NOT NULL,
    used_by     TEXT COLLATE "C" REFERENCES users (id),
    used_at     TEXT COLLATE "C",
    CHECK (expires_at > created_at),
    CHECK ((used_by IS NULL) = (used_at IS NULL))
  );
  CREATE INDEX invites_created_by ON invites (created_by, created_at);

  CREATE TABLE search_documents (
    archive_item_id  TEXT COLLATE "C" PRIMARY KEY REFERENCES archive_items (id),
    version          INTEGER NOT NULL,
    creator          TEXT COLLATE "C" NOT NULL,
    caption          TEXT COLLATE "C" NOT NULL,
    note             TEXT COLLATE "C" NOT NULL,
    type             TEXT COLLATE "C" NOT NULL,
    category         TEXT COLLATE "C" NOT NULL,
    summary          TEXT COLLATE "C" NOT NULL,
    tags             TEXT COLLATE "C" NOT NULL,
    useful_for       TEXT COLLATE "C" NOT NULL
  );
  `,
  /* 2: passwords (as SQLite migration 10) */ `
  ALTER TABLE users ADD COLUMN password_hash TEXT;
  CREATE TABLE password_failures (
    email      TEXT COLLATE "C" NOT NULL,
    failed_at  TEXT COLLATE "C" NOT NULL
  );
  CREATE INDEX password_failures_email ON password_failures (email, failed_at);
  `,
];

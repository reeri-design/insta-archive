/**
 * Builds a demo archive from a hand-picked selection of the user's own
 * archive: the chosen items are copied row for row, with their source
 * records, metadata, media, AI organizations and reviews, and their stored
 * media files are copied byte for byte.
 *
 * Why a copy and not a re-import: it keeps everything the real pipeline
 * produced (retrieved media, Reel frames and covers, AI output) exactly as
 * stored, with no network requests and no AI calls.
 *
 * Privacy: the people in the user's DMs are not part of the demo. In every
 * Messages source record their names are replaced with neutral aliases
 * ("Friend 1", "Chat 1"), in the stored message context, the raw export
 * entry and the export file path. Creators' public usernames, captions and
 * media stay as they are, so the result is for showing locally and must not
 * be committed or published (it lives under the git-ignored demo-data/).
 *
 * The personal database is only ever read.
 */
import { copyFileSync, existsSync, mkdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import type { DatabaseSync, SQLInputValue } from "node:sqlite";

export type FromPersonalSummary = {
  items: number;
  sourceRecords: number;
  redactedMessages: number;
  mediaAssets: number;
  mediaFiles: number;
  mediaBytes: number;
  aiOrganizations: number;
  missing: string[];
};

type Row = Record<string, SQLInputValue>;

/** Tables copied per item, in an order that satisfies the foreign keys. */
const ITEM_TABLES: { table: string; orderBy?: string }[] = [
  { table: "source_records" },
  { table: "original_metadata" },
  { table: "media_retrieval_requests" },
  // content assets before the frames derived from them
  { table: "media_assets", orderBy: "role = 'derived_frame', position, frame_time_ms" },
  { table: "ai_organizations", orderBy: "created_at" },
  { table: "curated_organizations" },
];

function insert(db: DatabaseSync, table: string, row: Row): void {
  const columns = Object.keys(row);
  db.prepare(`INSERT INTO ${table} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`).run(
    ...columns.map((c) => row[c] ?? null),
  );
}

/** Stable neutral aliases for the people and threads in the user's DMs. */
export class DmAliases {
  private readonly people = new Map<string, string>();
  private readonly threads = new Map<string, string>();

  person(name: string): string {
    let alias = this.people.get(name);
    if (!alias) this.people.set(name, (alias = `Friend ${this.people.size + 1}`));
    return alias;
  }

  thread(id: string): string {
    let alias = this.threads.get(id);
    if (!alias) this.threads.set(id, (alias = `Chat ${this.threads.size + 1}`));
    return alias;
  }
}

/** A Messages source record with every DM participant's name replaced. */
export function redactMessageRecord(row: Row, aliases: DmAliases): Row {
  const message = JSON.parse(String(row.message_json ?? "{}")) as Record<string, unknown>;
  const threadKey = String(message.threadId ?? row.export_file);
  const thread = aliases.thread(threadKey);
  const slug = thread.toLowerCase().replace(/\s+/g, "_");
  const owner = message.sentByOwner === true;
  const raw = JSON.parse(String(row.raw_json)) as Record<string, unknown>;
  const senderAlias = (name: unknown) => (owner ? "You" : typeof name === "string" && name ? aliases.person(name) : undefined);
  const redactedMessage: Record<string, unknown> = { ...message, threadId: `inbox/${slug}`, threadTitle: thread };
  delete redactedMessage.senderName;
  const sender = senderAlias(message.senderName);
  if (sender && !owner) redactedMessage.senderName = sender;
  if ("sender_name" in raw) raw.sender_name = senderAlias(raw.sender_name) ?? "A friend";
  // "<Name> sent an attachment." names the sender; any other text is conversation, and reactions name people.
  if (typeof raw.content === "string") {
    if (/ sent an attachment\.$/.test(raw.content)) raw.content = `${owner ? "You" : (sender ?? "A friend")} sent an attachment.`;
    else delete raw.content;
  }
  delete raw.reactions;
  return {
    ...row,
    message_json: JSON.stringify(redactedMessage),
    raw_json: JSON.stringify(raw),
    export_file: String(row.export_file).replace(/(messages\/[^/]+\/)[^/]+/, `$1${slug}`),
  };
}

export function buildDemoFromPersonal(options: {
  personal: DatabaseSync;
  personalMediaDir: string;
  demo: DatabaseSync;
  demoMediaDir: string;
  shortcodes: readonly string[];
  ownerId?: string;
}): FromPersonalSummary {
  const { personal, demo, personalMediaDir, demoMediaDir, shortcodes, ownerId = "local" } = options;
  const existing = demo.prepare("SELECT count(*) AS n FROM archive_items").get() as { n: number };
  if (existing.n > 0) throw new Error(`The demo archive already holds ${existing.n} items; rebuild it with --reset.`);

  const aliases = new DmAliases();
  const summary: FromPersonalSummary = {
    items: 0, sourceRecords: 0, redactedMessages: 0, mediaAssets: 0, mediaFiles: 0, mediaBytes: 0, aiOrganizations: 0, missing: [],
  };
  const files: string[] = [];

  demo.exec("BEGIN");
  try {
    for (const shortcode of shortcodes) {
      const item = personal
        .prepare("SELECT * FROM archive_items WHERE owner_id = ? AND identity_kind = 'shortcode' AND identity_value = ?")
        .get(ownerId, shortcode) as Row | undefined;
      if (!item) {
        summary.missing.push(shortcode);
        continue;
      }
      insert(demo, "archive_items", item);
      summary.items++;
      for (const { table, orderBy } of ITEM_TABLES) {
        const rows = personal
          .prepare(`SELECT * FROM ${table} WHERE archive_item_id = ?${orderBy ? ` ORDER BY ${orderBy}` : ""}`)
          .all(item.id as string) as Row[];
        for (const row of rows) {
          let copy = row;
          if (table === "source_records") {
            summary.sourceRecords++;
            if (row.source === "messages") {
              copy = redactMessageRecord(row, aliases);
              summary.redactedMessages++;
            }
          }
          if (table === "media_assets") {
            summary.mediaAssets++;
            if (row.retrieval_status === "stored") {
              const key = (JSON.parse(String(row.retrieval_json)) as { storageKey?: string }).storageKey;
              if (key) files.push(key);
            }
          }
          if (table === "ai_organizations") summary.aiOrganizations++;
          insert(demo, table, copy);
        }
      }
    }
    for (const key of files) {
      const from = join(personalMediaDir, key);
      if (!existsSync(from)) throw new Error(`Stored media file is missing from the personal archive: ${key}`);
    }
    demo.exec("COMMIT");
  } catch (error) {
    demo.exec("ROLLBACK");
    throw error;
  }

  for (const key of files) {
    const to = join(demoMediaDir, key);
    mkdirSync(dirname(to), { recursive: true });
    copyFileSync(join(personalMediaDir, key), to);
    summary.mediaFiles++;
  }
  summary.mediaBytes = files.reduce((n, key) => n + statSync(join(demoMediaDir, key)).size, 0);
  return summary;
}

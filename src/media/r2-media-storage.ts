/**
 * MediaStorage on Cloudflare R2 (any S3-compatible store works), through its
 * S3 API with signed requests (s3-signing.ts); no SDK.
 *
 * The same promises as LocalMediaStorage: bytes are stored exactly as given,
 * storing identical bytes again is a no-op, and different bytes under an
 * existing key are refused. "Never overwrite" is enforced by R2 itself with
 * If-None-Match: *, and each object records its SHA-256 (x-amz-meta-sha256)
 * so a repeat can be told from a conflict.
 *
 * signedUrl gives browsers a link straight to the object, so the app never
 * passes media bytes through itself. Links are signed from the start of the
 * hour and last SIGNED_LINK_HOURS, so a browser sees the same link (and keeps
 * its cached copy) for an hour at a time, and a page left open keeps working.
 *
 * Settings (mediaStorageFromEnv): MEDIA_STORAGE=r2, R2_ACCOUNT_ID,
 * R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET; optional R2_ENDPOINT
 * (another S3-compatible store) and R2_PREFIX (a folder inside the bucket).
 */
import { createHash } from "node:crypto";
import { MediaStorageConflictError, mimeTypeForKey, sha256, type MediaStorage, type StoredMedia } from "./media-storage.ts";
import { EMPTY_PAYLOAD_SHA256, presignUrl, signHeaders, type S3Credentials } from "./s3-signing.ts";

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

/** How long a signed media link works, counted from the start of the hour it was made in. */
export const SIGNED_LINK_HOURS = 12;

export type R2Options = {
  /** e.g. https://<account id>.r2.cloudflarestorage.com */
  endpoint: string;
  bucket: string;
  credentials: S3Credentials;
  /** Keys are stored under this folder, e.g. "personal/". */
  prefix?: string;
  /** "auto" for R2. */
  region?: string;
  fetch?: Fetch;
  now?: () => Date;
};

export class R2MediaStorage implements MediaStorage {
  private readonly options: Required<Omit<R2Options, "fetch" | "now">>;
  private readonly fetchImpl: Fetch;
  private readonly now: () => Date;

  constructor(options: R2Options) {
    this.options = { region: "auto", prefix: "", ...options, endpoint: options.endpoint.replace(/\/+$/, "") };
    this.fetchImpl = options.fetch ?? globalThis.fetch;
    this.now = options.now ?? (() => new Date());
  }

  async put(key: string, bytes: Uint8Array): Promise<StoredMedia> {
    const stored: StoredMedia = { storageKey: key, byteLength: bytes.byteLength, sha256: sha256(bytes) };
    const response = await this.request("PUT", key, {
      body: bytes,
      headers: {
        "content-type": mimeTypeForKey(key),
        "if-none-match": "*", // never replace an existing object
        "x-amz-meta-sha256": stored.sha256,
      },
    });
    if (response.ok) return stored;
    if (response.status === 412) {
      // Something is already there: the same bytes (fine) or different ones (refused).
      const existing = await this.request("HEAD", key);
      if (existing.ok && existing.headers.get("x-amz-meta-sha256") === stored.sha256) return stored;
      throw new MediaStorageConflictError(`Different media is already stored under ${key}`);
    }
    throw await storageError("store", key, response);
  }

  async has(key: string): Promise<boolean> {
    const response = await this.request("HEAD", key);
    if (response.ok) return true;
    if (response.status === 404) return false;
    throw await storageError("check", key, response);
  }

  async read(key: string): Promise<Uint8Array> {
    const response = await this.request("GET", key);
    if (!response.ok) throw await storageError("read", key, response);
    return new Uint8Array(await response.arrayBuffer());
  }

  signedUrl(key: string): string {
    const hour = new Date(Math.floor(this.now().getTime() / 3_600_000) * 3_600_000);
    return presignUrl({ url: this.urlFor(key), expiresInSeconds: SIGNED_LINK_HOURS * 3600, credentials: this.options.credentials, scope: { region: this.options.region }, date: hour });
  }

  private urlFor(key: string): URL {
    if (key.split("/").some((part) => part === ".." || part === ".") || key.startsWith("/")) throw new Error(`Invalid storage key: ${key}`);
    const path = `${this.options.bucket}/${this.options.prefix}${key}`.split("/").map(encodeURIComponent).join("/");
    return new URL(`${this.options.endpoint}/${path}`);
  }

  private async request(method: "GET" | "HEAD" | "PUT", key: string, init: { body?: Uint8Array; headers?: Record<string, string> } = {}): Promise<Response> {
    const url = this.urlFor(key);
    const payloadSha256 = init.body ? createHash("sha256").update(init.body).digest("hex") : EMPTY_PAYLOAD_SHA256;
    const headers = signHeaders({
      method,
      url,
      headers: init.headers ?? {},
      payloadSha256,
      credentials: this.options.credentials,
      scope: { region: this.options.region },
      date: this.now(),
    });
    // slice(): a copy on its own ArrayBuffer, the kind fetch accepts as a body.
    return this.fetchImpl(url.toString(), { method, headers, ...(init.body && { body: init.body.slice() }) });
  }
}

async function storageError(action: string, key: string, response: Response): Promise<Error> {
  const detail = (await response.text().catch(() => "")).match(/<Code>([^<]+)<\/Code>/)?.[1];
  return new Error(`Could not ${action} ${key} in cloud storage: HTTP ${response.status}${detail ? ` (${detail})` : ""}`);
}

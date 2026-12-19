/**
 * AWS Signature Version 4 for S3-compatible storage (Cloudflare R2, Amazon
 * S3), on node:crypto, so no SDK is needed. Two forms:
 *
 * - signHeaders: an Authorization header for a request the server makes
 *   (PUT, HEAD, GET).
 * - presignUrl: a link with the signature in its query, so a browser can GET
 *   one object directly until it expires.
 *
 * Path-style URLs (https://<endpoint>/<bucket>/<key>). Follows
 * https://docs.aws.amazon.com/AmazonS3/latest/API/sig-v4-authenticating-requests.html
 */
import { createHash, createHmac } from "node:crypto";

export type S3Credentials = { accessKeyId: string; secretAccessKey: string };
export type S3Scope = { region: string; service?: string };

/** The SHA-256 of an empty body, and the marker for an unsigned (presigned) one. */
export const EMPTY_PAYLOAD_SHA256 = createHash("sha256").update("").digest("hex");
export const UNSIGNED_PAYLOAD = "UNSIGNED-PAYLOAD";

/** Headers for one request, Authorization included. `headers` may add e.g. Range or If-None-Match (all are signed). */
export function signHeaders(options: {
  method: string;
  url: URL;
  headers?: Record<string, string>;
  payloadSha256: string;
  credentials: S3Credentials;
  scope: S3Scope;
  date: Date;
}): Record<string, string> {
  const { amzDate, day } = stamps(options.date);
  const headers: Record<string, string> = {
    ...lowerKeys(options.headers ?? {}),
    host: options.url.host,
    "x-amz-content-sha256": options.payloadSha256,
    "x-amz-date": amzDate,
  };
  const signedHeaders = Object.keys(headers).sort().join(";");
  const canonical = [
    options.method,
    canonicalPath(options.url),
    canonicalQuery(options.url.searchParams),
    ...Object.keys(headers)
      .sort()
      .map((name) => `${name}:${headers[name]!.trim().replace(/\s+/g, " ")}`),
    "",
    signedHeaders,
    options.payloadSha256,
  ].join("\n");
  const scope = credentialScope(day, options.scope);
  const signature = sign(options.credentials.secretAccessKey, day, options.scope, stringToSign(amzDate, scope, canonical));
  // fetch sets Host itself.
  const rest = Object.fromEntries(Object.entries(headers).filter(([name]) => name !== "host"));
  return {
    ...rest,
    authorization: `AWS4-HMAC-SHA256 Credential=${options.credentials.accessKeyId}/${scope},SignedHeaders=${signedHeaders},Signature=${signature}`,
  };
}

/** A GET link valid for `expiresInSeconds` from `date` (at most 7 days). */
export function presignUrl(options: { url: URL; expiresInSeconds: number; credentials: S3Credentials; scope: S3Scope; date: Date }): string {
  const { amzDate, day } = stamps(options.date);
  const scope = credentialScope(day, options.scope);
  const url = new URL(options.url);
  url.searchParams.set("X-Amz-Algorithm", "AWS4-HMAC-SHA256");
  url.searchParams.set("X-Amz-Credential", `${options.credentials.accessKeyId}/${scope}`);
  url.searchParams.set("X-Amz-Date", amzDate);
  url.searchParams.set("X-Amz-Expires", String(Math.min(Math.max(1, Math.floor(options.expiresInSeconds)), 604_800)));
  url.searchParams.set("X-Amz-SignedHeaders", "host");
  const canonical = ["GET", canonicalPath(url), canonicalQuery(url.searchParams), `host:${url.host}`, "", "host", UNSIGNED_PAYLOAD].join("\n");
  const signature = sign(options.credentials.secretAccessKey, day, options.scope, stringToSign(amzDate, scope, canonical));
  return `${url.origin}${canonicalPath(url)}?${canonicalQuery(url.searchParams)}&X-Amz-Signature=${signature}`;
}

/** Percent-encoding as SigV4 wants it: everything but A–Z a–z 0–9 - . _ ~ (and "/" in paths). */
export function uriEncode(value: string, keepSlash = false): string {
  return [...new TextEncoder().encode(value)]
    .map((byte) => {
      const char = String.fromCharCode(byte);
      if (/[A-Za-z0-9\-._~]/.test(char) || (keepSlash && char === "/")) return char;
      return `%${byte.toString(16).toUpperCase().padStart(2, "0")}`;
    })
    .join("");
}

function canonicalPath(url: URL): string {
  // The URL keeps the path percent-encoded; decode it first so it is encoded exactly once.
  return uriEncode(decodeURIComponent(url.pathname), true);
}

function canonicalQuery(params: URLSearchParams): string {
  return [...params.entries()]
    .map(([key, value]) => [uriEncode(key), uriEncode(value)] as const)
    .sort(([a, av], [b, bv]) => (a < b ? -1 : a > b ? 1 : av < bv ? -1 : av > bv ? 1 : 0))
    .map(([key, value]) => `${key}=${value}`)
    .join("&");
}

function credentialScope(day: string, scope: S3Scope): string {
  return `${day}/${scope.region}/${scope.service ?? "s3"}/aws4_request`;
}

function stringToSign(amzDate: string, scope: string, canonicalRequest: string): string {
  return ["AWS4-HMAC-SHA256", amzDate, scope, createHash("sha256").update(canonicalRequest).digest("hex")].join("\n");
}

function sign(secret: string, day: string, scope: S3Scope, text: string): string {
  const key = [day, scope.region, scope.service ?? "s3", "aws4_request"].reduce<Buffer | string>(
    (k, part) => createHmac("sha256", k).update(part).digest(),
    `AWS4${secret}`,
  );
  return createHmac("sha256", key).update(text).digest("hex");
}

function stamps(date: Date): { amzDate: string; day: string } {
  const amzDate = date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  return { amzDate, day: amzDate.slice(0, 8) };
}

function lowerKeys(headers: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
}

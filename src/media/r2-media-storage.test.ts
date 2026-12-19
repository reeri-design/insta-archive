import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { MediaStorageConflictError } from "./media-storage.ts";
import { R2MediaStorage } from "./r2-media-storage.ts";

/** A tiny S3 stand-in: objects by path, If-None-Match: *, x-amz-meta-*; it also checks every request is signed. */
function fakeR2() {
  const objects = new Map<string, { bytes: Uint8Array; type: string; meta: Record<string, string> }>();
  const requests: { method: string; url: string }[] = [];
  const fetch = async (url: string, init?: RequestInit): Promise<Response> => {
    const method = init?.method ?? "GET";
    const headers = new Headers(init?.headers);
    requests.push({ method, url });
    assert.match(headers.get("authorization") ?? "", /^AWS4-HMAC-SHA256 Credential=key-id\/\d{8}\/auto\/s3\/aws4_request,/);
    const path = new URL(url).pathname;
    const object = objects.get(path);
    if (method === "PUT") {
      if (headers.get("if-none-match") === "*" && object) return new Response("<Error><Code>PreconditionFailed</Code></Error>", { status: 412 });
      objects.set(path, { bytes: new Uint8Array(init?.body as Uint8Array), type: headers.get("content-type") ?? "", meta: { sha256: headers.get("x-amz-meta-sha256") ?? "" } });
      return new Response(null, { status: 200 });
    }
    if (!object) return new Response(method === "HEAD" ? null : "<Error><Code>NoSuchKey</Code></Error>", { status: 404 });
    const responseHeaders = { "content-type": object.type, "x-amz-meta-sha256": object.meta.sha256 ?? "" };
    return new Response(method === "HEAD" ? null : object.bytes.slice(), { status: 200, headers: responseHeaders });
  };
  return { objects, requests, fetch };
}

const KEY = "ab/abc123/def456.jpg";
const bytes = (text: string) => new TextEncoder().encode(text);
let r2: ReturnType<typeof fakeR2>;
let storage: R2MediaStorage;

beforeEach(() => {
  r2 = fakeR2();
  storage = new R2MediaStorage({
    endpoint: "https://account.r2.cloudflarestorage.com/",
    bucket: "insta-archive",
    prefix: "personal/",
    credentials: { accessKeyId: "key-id", secretAccessKey: "secret" },
    fetch: r2.fetch,
    now: () => new Date("2026-12-19T10:20:30Z"),
  });
});

describe("R2 media storage", () => {
  test("stores bytes exactly, under the bucket and prefix, with their type", async () => {
    const stored = await storage.put(KEY, bytes("original"));
    assert.equal(stored.byteLength, 8);
    const object = r2.objects.get(`/insta-archive/personal/${KEY}`);
    assert.deepEqual(object?.bytes, bytes("original"));
    assert.equal(object?.type, "image/jpeg");
    assert.equal(object?.meta.sha256, stored.sha256);
    assert.ok(await storage.has(KEY));
    assert.deepEqual(await storage.read(KEY), bytes("original"));
    assert.equal(await storage.has("ab/other.jpg"), false);
  });

  test("storing the same bytes again is fine; different bytes are refused, never overwritten", async () => {
    await storage.put(KEY, bytes("original"));
    await storage.put(KEY, bytes("original"));
    await assert.rejects(storage.put(KEY, bytes("changed")), MediaStorageConflictError);
    assert.deepEqual(await storage.read(KEY), bytes("original"));
  });

  test("refuses keys that try to leave their folder", async () => {
    await assert.rejects(storage.put("../escape.jpg", bytes("x")), /Invalid storage key/);
    assert.throws(() => storage.signedUrl("/abs.jpg"), /Invalid storage key/);
  });

  test("errors say what failed", async () => {
    await assert.rejects(storage.read("missing.jpg"), /Could not read missing\.jpg in cloud storage: HTTP 404 \(NoSuchKey\)/);
  });

  test("gives browsers a signed link that stays the same within an hour", () => {
    const link = new URL(storage.signedUrl(KEY));
    assert.equal(link.origin + link.pathname, `https://account.r2.cloudflarestorage.com/insta-archive/personal/${KEY}`);
    assert.equal(link.searchParams.get("X-Amz-Date"), "20261219T100000Z");
    assert.equal(link.searchParams.get("X-Amz-Expires"), "43200");
    assert.ok(link.searchParams.get("X-Amz-Signature"));
    assert.ok(!link.toString().includes("secret"));
  });
});

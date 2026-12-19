/**
 * Repository behaviour the other shared tests don't reach: AI enrichment
 * claims, failures and candidates, and the media retrieval queue. Runs on
 * SQLite and (npm run test:postgres) on Postgres.
 */
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import type { AiOrganization, AiOrganizationId, ArchiveItemId, MediaAsset, MediaAssetId, SourceKind, SourceRecordId, UserId } from "../domain/archive-item.ts";
import type { MediaRetrievalRequest } from "../domain/media-retrieval.ts";
import type { ArchiveRepository } from "./archive-repository.ts";
import { openTestDatabase } from "./test-database.ts";

const OWNER = "owner-1" as UserId;
const T0 = "2026-10-01T09:00:00.000Z";
const at = (minutes: number) => new Date(Date.parse(T0) + minutes * 60_000).toISOString();
const id = (sc: string) => `owner-1:shortcode:${sc}` as ArchiveItemId;
let repo: ArchiveRepository;

beforeEach(async () => {
  repo = (await openTestDatabase()).archive;
});

async function addItem(sc: string, options: { source?: SourceKind; occurredAt?: string; importedAt?: string; caption?: string } = {}) {
  await repo.saveArchiveItem({
    id: id(sc), ownerId: OWNER, identity: { kind: "shortcode", shortcode: sc }, kind: "post",
    canonicalUrl: `https://www.instagram.com/p/${sc}/`, createdAt: T0, updatedAt: T0,
  });
  const sourceId = `${id(sc)}:src` as SourceRecordId;
  await repo.addSourceRecords([{
    id: sourceId, archiveItemId: id(sc), source: options.source ?? "saved", originalUrl: `https://www.instagram.com/p/${sc}/`,
    occurredAt: options.occurredAt ?? T0, exportLocation: { file: "saved.json" }, raw: {}, importedAt: options.importedAt ?? T0,
  }]);
  if (options.caption) {
    await repo.saveOriginalMetadata(id(sc), { caption: { value: options.caption, provenance: { from: "export", sourceRecordId: sourceId } } });
  }
}

const suggestion = (sc: string, n: number, createdAt: string): AiOrganization => ({
  id: `${id(sc)}:ai:${n}` as AiOrganizationId, archiveItemId: id(sc), fields: { type: "idea", tags: ["x"], usefulFor: [] }, confidence: 0.5,
  taxonomyVersion: "v1", provider: "test", model: "m", promptVersion: "p1", createdAt,
});

const storedImage = (sc: string, retrievedAt: string): MediaAsset => ({
  id: `${id(sc)}:media:0` as MediaAssetId, archiveItemId: id(sc), mediaType: "image", role: "content", position: 0,
  retrieval: { status: "stored", storageKey: `k/${sc}.jpg`, mimeType: "image/jpeg", retrievedAt },
});

describe("AI enrichment claims", () => {
  test("one worker at a time; the holder may renew; an expired claim can be taken over", async () => {
    await addItem("A");
    assert.equal(await repo.claimAiEnrichment(id("A"), { workerId: "w1", now: at(0), expiresAt: at(10) }), true);
    assert.equal(await repo.claimAiEnrichment(id("A"), { workerId: "w2", now: at(1), expiresAt: at(11) }), false);
    assert.equal(await repo.claimAiEnrichment(id("A"), { workerId: "w1", now: at(2), expiresAt: at(12) }), true);
    assert.equal(await repo.claimAiEnrichment(id("A"), { workerId: "w2", now: at(12), expiresAt: at(22) }), true);

    // Only the holder's result is written.
    assert.equal(await repo.appendAiOrganizationIfClaimed(suggestion("A", 1, at(13)), "w1"), false);
    assert.equal(await repo.appendAiOrganizationIfClaimed(suggestion("A", 2, at(13)), "w2"), true);
    assert.deepEqual((await repo.getArchiveItemAggregate(id("A")))?.aiSuggestions.map((s) => s.id), [`${id("A")}:ai:2`]);

    await repo.releaseAiEnrichmentClaim(id("A"), "w2");
    assert.equal(await repo.claimAiEnrichment(id("A"), { workerId: "w3", now: at(14), expiresAt: at(24) }), true);
    await assert.rejects(repo.claimAiEnrichment(id("A"), { workerId: "w3", now: at(30), expiresAt: at(30) }), /expire after/);
  });
});

describe("AI enrichment failures", () => {
  test("count failures in a row, schedule retries for temporary ones, and clear on success", async () => {
    await addItem("A");
    const failure = { itemId: id("A"), category: "temporary" as const, errorCode: "provider_error", message: "503", statusCode: 503, failedAt: at(0) };
    const delay = (attempts: number) => attempts * 60_000;
    assert.deepEqual(await repo.recordAiEnrichmentFailure(failure, { retryDelayMs: delay }), { ...failure, attempts: 1, nextRetryAt: at(1) });
    const second = await repo.recordAiEnrichmentFailure({ ...failure, failedAt: at(5) }, { retryDelayMs: delay });
    assert.deepEqual([second.attempts, second.nextRetryAt], [2, at(7)]);
    assert.deepEqual(await repo.getAiEnrichmentFailure(id("A")), { ...failure, failedAt: at(5), attempts: 2, nextRetryAt: at(7) });

    const rejected = await repo.recordAiEnrichmentFailure({ itemId: id("A"), category: "provider_rejected", errorCode: "refused", message: "no", failedAt: at(9) }, { retryDelayMs: delay });
    assert.equal(rejected.nextRetryAt, undefined);
    await repo.clearAiEnrichmentFailure(id("A"));
    assert.equal(await repo.getAiEnrichmentFailure(id("A")), undefined);
  });
});

describe("AI enrichment candidates", () => {
  test("unorganized items, newest first; organized ones come back when media is stored after", async () => {
    await addItem("Old", { occurredAt: at(0), caption: "hello" });
    await addItem("New", { occurredAt: at(5), importedAt: at(100), source: "messages" });
    await addItem("Liked", { occurredAt: at(9), source: "liked" });

    const candidates = await repo.listAiEnrichmentCandidates(OWNER, { sources: ["saved", "messages"] });
    assert.deepEqual(candidates.map((c) => [c.itemId, c.priority, c.hasCaption, c.hasStoredMedia, c.sources]), [
      [id("New"), "new", false, false, ["messages"]],
      [id("Old"), "backfill", true, false, ["saved"]],
    ]);

    await repo.appendAiOrganization(suggestion("Old", 1, at(20)));
    assert.deepEqual((await repo.listAiEnrichmentCandidates(OWNER, { sources: ["saved"] })).map((c) => c.itemId), []);
    await repo.saveMediaAssets([storedImage("Old", at(30))]);
    const again = await repo.listAiEnrichmentCandidates(OWNER, { sources: ["saved"] });
    assert.deepEqual(again.map((c) => [c.itemId, c.hasStoredMedia, c.latestOrganization]), [[id("Old"), true, { promptVersion: "p1", createdAt: at(20) }]]);
  });

  test("claimed, rejected and not-yet-retryable items can be left out", async () => {
    await addItem("A");
    await addItem("B");
    await addItem("C");
    await repo.claimAiEnrichment(id("A"), { workerId: "w", now: at(0), expiresAt: at(10) });
    await repo.recordAiEnrichmentFailure({ itemId: id("B"), category: "provider_rejected", errorCode: "x", message: "x", failedAt: at(0) }, { retryDelayMs: () => 0 });
    await repo.recordAiEnrichmentFailure({ itemId: id("C"), category: "temporary", errorCode: "x", message: "x", failedAt: at(0) }, { retryDelayMs: () => 600_000 });
    const ids = async (options: Parameters<ArchiveRepository["listAiEnrichmentCandidates"]>[1]) =>
      (await repo.listAiEnrichmentCandidates(OWNER, options)).map((c) => c.itemId).sort();
    assert.deepEqual(await ids({}), [id("A"), id("B"), id("C")]);
    assert.deepEqual(await ids({ unclaimedAt: at(5) }), [id("B"), id("C")]);
    assert.deepEqual(await ids({ unclaimedAt: at(10) }), [id("A"), id("B"), id("C")]); // the claim has expired
    assert.deepEqual(await ids({ excludeProviderRejected: true }), [id("A"), id("C")]);
    assert.deepEqual(await ids({ retryableAt: at(5) }), [id("A"), id("B")]);
    assert.deepEqual(await ids({ retryableAt: at(11) }), [id("A"), id("B"), id("C")]);
  });
});

describe("media retrieval queue", () => {
  const request = (sc: string, overrides: Partial<MediaRetrievalRequest> = {}): MediaRetrievalRequest => ({
    archiveItemId: id(sc), priority: 0, status: "pending", attempts: 0, createdAt: T0, updatedAt: T0, ...overrides,
  });

  test("enqueues once, lists what's due by priority then waiting time, and counts by status", async () => {
    for (const sc of ["A", "B", "C", "D"]) await addItem(sc);
    assert.equal(await repo.enqueueMediaRetrieval(request("A", { createdAt: at(3) })), true);
    assert.equal(await repo.enqueueMediaRetrieval(request("A")), false);
    await repo.enqueueMediaRetrieval(request("B", { priority: 5, createdAt: at(4) }));
    await repo.enqueueMediaRetrieval(request("C", { createdAt: at(1), nextAttemptAt: at(50) }));
    await repo.saveMediaRetrievalRequest(request("D", {
      status: "failed", attempts: 1, nextAttemptAt: at(2), lastAttemptAt: at(1),
      lastFailure: { kind: "temporary", code: "network_error", message: "offline" },
    }));

    const due = await repo.listDueMediaRetrievals(at(10), 10, { ownerId: OWNER });
    assert.deepEqual(due.map((r) => r.archiveItemId), [id("B"), id("D"), id("A")]);
    assert.deepEqual((await repo.listDueMediaRetrievals(at(60), 10)).map((r) => r.archiveItemId), [id("B"), id("D"), id("A"), id("C")]);
    assert.deepEqual((await repo.listDueMediaRetrievals(at(10), 10, { maxPriority: 0 })).map((r) => r.archiveItemId), [id("D"), id("A")]);
    assert.deepEqual(await repo.getMediaRetrievalRequest(id("D")), request("D", {
      status: "failed", attempts: 1, nextAttemptAt: at(2), lastAttemptAt: at(1),
      lastFailure: { kind: "temporary", code: "network_error", message: "offline" },
    }));
    assert.deepEqual(await repo.countMediaRetrievalsByStatus({ ownerId: OWNER }), { pending: 3, stored: 0, failed: 1, unavailable: 0 });
  });

  test("Reel frames are replaced together, and listed per owner", async () => {
    await addItem("R");
    const frame = (n: number): MediaAsset => ({
      id: `${id("R")}:frame:${n}` as MediaAssetId, archiveItemId: id("R"), mediaType: "image", role: "derived_frame", frameTimeMs: n * 1000,
      retrieval: { status: "stored", storageKey: `k/${n}.jpg`, mimeType: "image/jpeg", retrievedAt: T0 },
    });
    await repo.saveMediaAssets([frame(1), frame(2), frame(3)]);
    await repo.replaceReelFrames(id("R"), [frame(7)]);
    assert.deepEqual((await repo.getArchiveItemAggregate(id("R")))?.media.map((m) => m.id), [`${id("R")}:frame:7`]);
    assert.deepEqual(await repo.listItemIdsWithReelFrames(OWNER), [id("R")]);
    assert.deepEqual(await repo.listItemIdsWithReelFrames("someone-else" as UserId), []);
  });
});

describe("transactions", () => {
  test("everything in withTransaction lands together, or nothing does", async () => {
    await assert.rejects(
      repo.withTransaction(async (tx) => {
        await tx.saveArchiveItem({
          id: id("T"), ownerId: OWNER, identity: { kind: "shortcode", shortcode: "T" }, kind: "post",
          canonicalUrl: "https://www.instagram.com/p/T/", createdAt: T0, updatedAt: T0,
        });
        throw new Error("stop");
      }),
      /stop/,
    );
    assert.equal(await repo.getArchiveItem(id("T")), undefined);
    await repo.withTransaction(async (tx) => {
      await tx.saveArchiveItem({
        id: id("T"), ownerId: OWNER, identity: { kind: "shortcode", shortcode: "T" }, kind: "post",
        canonicalUrl: "https://www.instagram.com/p/T/", createdAt: T0, updatedAt: T0,
      });
    });
    assert.ok(await repo.getArchiveItem(id("T")));
  });
});

describe("loading many items at once", () => {
  test("gives exactly what loading them one by one gives, and leaves out unknown ids", async () => {
    await addItem("A", { caption: "first" });
    await addItem("B", { source: "messages" });
    await addItem("C");
    await repo.appendAiOrganization(suggestion("A", 1, at(1)));
    await repo.appendAiOrganization(suggestion("A", 2, at(2)));
    await repo.saveMediaAssets([storedImage("B", at(3))]);
    await repo.enqueueMediaRetrieval({ archiveItemId: id("B"), priority: 0, status: "pending", attempts: 0, createdAt: T0, updatedAt: T0 });

    const ids = [id("C"), id("A"), id("missing"), id("B"), id("A")];
    const aggregates = await repo.getArchiveItemAggregates(ids);
    assert.deepEqual([...aggregates.keys()].sort(), [id("A"), id("B"), id("C")]);
    for (const itemId of [id("A"), id("B"), id("C")]) assert.deepEqual(aggregates.get(itemId), await repo.getArchiveItemAggregate(itemId));

    const requests = await repo.getMediaRetrievalRequests(ids);
    assert.deepEqual([...requests.keys()], [id("B")]);
    assert.deepEqual(requests.get(id("B")), await repo.getMediaRetrievalRequest(id("B")));
    assert.deepEqual(await repo.getArchiveItemAggregates([]), new Map());
  });
});

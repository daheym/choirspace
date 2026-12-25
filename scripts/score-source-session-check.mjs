import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { build } from "esbuild";
import { indexedDB } from "fake-indexeddb";

Object.defineProperty(globalThis, "indexedDB", { value: indexedDB });

const bundled = await build({ stdin: { resolveDir: process.cwd(), contents: `
  export * from "./lib/offline/score-source-session";
  export * from "./lib/offline/practice-media-memory";
  export { resolvePracticeAsset } from "./lib/offline/asset-resolver";
  export { pauseOfflineSaving } from "./lib/offline/storage-pause";
` }, bundle: true, platform: "node", format: "esm", write: false });
const {
  clearPracticeMediaMemory,
  createScoreSourceSession,
  practiceMediaMemoryFileLimit,
  pauseOfflineSaving,
  readPracticeMediaMemory,
  resolvePracticeAsset,
  retainPracticeMediaInMemory,
  scoreAssetKey,
} = await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString("base64")}`);
const asset = {
  assetId: "file-a", assetType: "musicxml", userId: "user-a", organizationId: "org-a",
  membershipId: "member-a", ensembleId: "ensemble-a", pieceId: "piece-a",
  remoteFingerprint: "object-version-a", logicalGroupId: "part-a", expectedSize: null,
  mimeType: "application/vnd.recordare.musicxml+xml", title: "Fixture", downloadUrl: "/authorized/fixture",
};
const initial = "https://storage.invalid/initial";
const refreshed = "https://storage.invalid/refreshed";

function fixture(options = {}) {
  const counts = { authorization: 0, bytes: 0, blobs: 0, revoked: 0 };
  const session = createScoreSourceSession(options.context ?? "page-a:member:voice-a", {
    fetcher: async (url, init) => {
      init?.signal?.throwIfAborted();
      if (url.startsWith("/authorized/")) {
        counts.authorization++;
        return options.authorize ? options.authorize() : Response.json({
          signedUrl: refreshed, remoteFingerprint: asset.remoteFingerprint,
        });
      }
      counts.bytes++;
      if (options.download) return options.download(url, init);
      return new Response("<score-partwise/>");
    },
    createObjectUrl: () => { counts.blobs++; return `blob:fixture-${counts.blobs}`; },
    revokeObjectUrl: () => { counts.revoked++; },
    ...(options.resolve ? { resolve: options.resolve } : {}),
  });
  return { session, counts };
}

// Exact same asset: one promise even for consumers mounting after completion.
for (const supplied of [initial, undefined]) {
  const { session, counts } = fixture();
  const osmd = session.get(asset, supplied);
  const alphaTab = session.get({ ...asset }, supplied);
  assert.equal(osmd, alphaTab);
  const [sheet, playback] = await Promise.all([osmd, alphaTab]);
  assert.equal(sheet.url, playback.url);
  assert.equal(await session.get(asset, supplied), sheet);
  assert.deepEqual(counts, { authorization: supplied ? 0 : 1, bytes: 1, blobs: 1, revoked: 0 });
  session.dispose();
  assert.equal(counts.revoked, 1);
  await assert.rejects(session.get(asset, supplied));
}

// PDF resolution never acquires bytes or constructs a Blob; PDF.js owns the URL.
{
  const { session, counts } = fixture({ download: () => new Response(new Uint8Array(2 * 1024 * 1024 + 1)) });
  await assert.rejects(session.get(asset, initial), /score_source_unavailable/);
  assert.equal(counts.blobs, 0, "oversized remote MusicXML never becomes an object URL");
  session.dispose();
}

{
  const { session, counts } = fixture();
  const pdf = { ...asset, assetType: "pdf", mimeType: "application/pdf" };
  assert.equal((await session.get(pdf, initial)).url, initial);
  assert.deepEqual(counts, { authorization: 0, bytes: 0, blobs: 0, revoked: 0 });
  assert.equal((await session.recover(pdf)).url, refreshed);
  assert.equal(counts.authorization, 1);
  await assert.rejects(session.recover(pdf));
  assert.equal((await session.retry(pdf)).url, refreshed);
  assert.equal(counts.authorization, 2);
  assert.equal(counts.bytes, 0);
  session.dispose();
  const absent = fixture();
  assert.equal((await absent.session.get(pdf)).url, refreshed);
  assert.equal(absent.counts.authorization, 1);
  absent.session.dispose();
}

// Expiry (Storage rejects), 401/403 and network failure share one bounded refresh.
for (const failure of [400, 401, 403, "network"]) {
  const { session, counts } = fixture({ download: (url) => {
    if (url === initial) {
      if (failure === "network") throw new TypeError("fixture network failure");
      return new Response(null, { status: failure });
    }
    return new Response("<score-partwise/>");
  } });
  await Promise.all([session.get(asset, initial), session.get(asset, initial)]);
  assert.equal(counts.authorization, 1);
  assert.equal(counts.bytes, 2); // one failed initial attempt + one successful body
  session.dispose();
}

// A rejected refresh is evicted. Retrying uses the stable path, never old initial URL.
{
  let unavailable = true;
  const { session, counts } = fixture({ download: () => {
    if (unavailable) throw new Error("fixture unavailable");
    return new Response("<score-partwise/>");
  } });
  await assert.rejects(session.get(asset, initial), /^Error: score_source_unavailable$/);
  assert.equal(counts.authorization, 1);
  assert.equal(counts.bytes, 2);
  unavailable = false;
  await session.get(asset, initial);
  assert.equal(counts.authorization, 2);
  assert.equal(counts.bytes, 3);
  session.dispose();
}

// Every asset/context dimension partitions; array encoding also prevents delimiter collisions.
for (const field of ["userId", "organizationId", "membershipId", "ensembleId", "pieceId", "assetId", "remoteFingerprint", "logicalGroupId", "downloadUrl"]) {
  const other = { ...asset, [field]: `${asset[field]}-different` };
  assert.notEqual(scoreAssetKey(asset), scoreAssetKey(other));
  const { session, counts } = fixture();
  await Promise.all([session.get(asset, initial), session.get(other, initial)]);
  assert.equal(counts.bytes, 2);
  session.dispose();
}
assert.notEqual(scoreAssetKey({ ...asset, userId: "a:b", organizationId: "c" }), scoreAssetKey({ ...asset, userId: "a", organizationId: "b:c" }));
for (const context of ["organization-switch", "score-switch", "role-switch", "voice-switch", "logout-reopen"]) {
  let finish;
  let started;
  const startedPromise = new Promise((resolve) => { started = resolve; });
  let signal;
  const old = fixture({ download: (_url, init) => {
    signal = init.signal;
    started();
    return new Promise((resolve) => { finish = resolve; });
  } });
  const pending = old.session.get(asset, initial);
  await startedPromise;
  old.session.dispose();
  assert.equal(signal.aborted, true);
  finish(new Response("<score-partwise/>"));
  await assert.rejects(pending);
  assert.equal(old.counts.blobs, 0);
  assert.equal(old.counts.authorization, 0);
  await assert.rejects(old.session.get(asset));
  const next = fixture({ context });
  await next.session.get(asset);
  assert.equal(next.counts.authorization, 1);
  next.session.dispose();
}

// Local-first content is shared without any origin request; cleanup owns its URL.
{
  let completeAuthorization;
  let started;
  const startedPromise = new Promise((resolve) => { started = resolve; });
  const { session, counts } = fixture({ authorize: () => {
    started();
    return new Promise((resolve) => { completeAuthorization = resolve; });
  } });
  const pending = session.get(asset);
  await startedPromise;
  session.dispose();
  completeAuthorization(Response.json({ signedUrl: refreshed }));
  await assert.rejects(pending);
  assert.equal(counts.authorization, 1);
  assert.equal(counts.bytes, 0);
  assert.equal(counts.blobs, 0);
}

// A local resolver that finishes after cancellation must release its result.
{
  let completeLocal;
  let released = 0;
  const { session } = fixture({ resolve: () => new Promise((resolve) => { completeLocal = resolve; }) });
  const pending = session.get(asset, initial, false);
  session.dispose();
  completeLocal({ source: "local", url: "blob:late", release: () => { released++; } });
  await assert.rejects(pending);
  assert.equal(released, 1);
}

// Local-first content is shared without any origin request; cleanup owns its URL.
{
  let released = 0;
  const { session, counts } = fixture({ resolve: async (_asset, { allowRemote }) => {
    assert.equal(allowRemote, false);
    return { source: "local", url: "blob:prepared", release: () => { released++; } };
  } });
  await Promise.all([session.get(asset, initial, false), session.get(asset, initial, false)]);
  assert.deepEqual(counts, { authorization: 0, bytes: 0, blobs: 0, revoked: 0 });
  session.dispose();
  assert.equal(released, 1);
  const unprepared = fixture();
  await assert.rejects(unprepared.session.get(asset, initial, false));
  assert.equal(unprepared.counts.authorization, 0);
  unprepared.session.dispose();
}

// Guard the bounded surface in addition to behavior tests above.
const broker = await readFile("lib/offline/score-source-session.ts", "utf8");
assert.doesNotMatch(broker, /console\.|localStorage|sessionStorage|indexedDB|service_role|user_metadata/);
const pdfSource = await readFile("components/pdf/PdfDocumentViewer.tsx", "utf8");
assert.doesNotMatch(pdfSource, /fetch\(|arrayBuffer\(/);
assert.match(pdfSource, /await pdf\.getDownloadInfo\(\)[\s\S]*?await pdf\.getData\(\)/);
const member = await readFile("components/PieceMemberPreview.tsx", "utf8");
assert.match(member, /signedFileById\.get\(asset\.assetId\)\?\.signedUrl/);
assert.match(member, /if \(!optimizeScoreLoading \|\| !offlinePackage\) return content/);
const pieceReadModel = await readFile("lib/pieces/read-model.ts", "utf8");
const signingBlock = pieceReadModel.slice(
  pieceReadModel.indexOf("const [signedFiles, signedReferenceRecordings, signedRecordings]"),
  pieceReadModel.indexOf("return {", pieceReadModel.indexOf("const [signedFiles, signedReferenceRecordings, signedRecordings]")),
);
assert.match(signingBlock, /includeRecordingUrls\s*\? withSignedUrls/u);
assert.match(
  signingBlock,
  /includeRecordingUrls\s*\? withPieceReferenceRecordingSignedUrls/u,
);
assert.match(
  signingBlock,
  /includeRecordingUrls\s*\? withRecordingSignedUrls/u,
);
console.log("Score source sessions: PDF direct URL, shared MusicXML acquisition, recovery, isolation and cleanup PASS.");

pauseOfflineSaving(asset);
const realNow = Date.now;
let now = realNow();
Date.now = () => now;
try {
  const first = fixture();
  await first.session.get(asset, initial);
  assert.equal(first.counts.bytes, 1);
  first.session.dispose();
  const next = fixture({ context: "reopened-piece" });
  await next.session.get(asset);
  assert.equal(next.counts.authorization, 1);
  assert.equal(next.counts.bytes, 0, "reopening checks entitlement without downloading again");
  await assert.rejects(next.session.get(asset, null, false), /score_source_unavailable/);
  next.session.dispose();

  const otherRevision = { ...asset, remoteFingerprint: "object-version-b" };
  assert.equal(readPracticeMediaMemory(otherRevision), null);
  for (const field of ["userId", "organizationId", "membershipId", "ensembleId", "pieceId", "assetId"]) {
    assert.equal(readPracticeMediaMemory({ ...asset, [field]: "different" }), null);
  }
  const denied = fixture({ authorize: () => new Response(null, { status: 403 }) });
  await assert.rejects(denied.session.get(asset), /score_source_unavailable/);
  assert.equal(denied.counts.bytes, 0);
  assert.equal(readPracticeMediaMemory(asset), null);
  denied.session.dispose();

  const record = fixture();
  await record.session.get(asset, initial);
  record.session.dispose();
  now += 3 * 60 * 60 * 1000;
  assert.equal(readPracticeMediaMemory(asset), null);
  const expired = fixture();
  await expired.session.get(asset, initial);
  assert.equal(expired.counts.bytes, 1, "the three-hour lifetime is not extended on reuse");
  expired.session.dispose();

  const audio = { ...asset, assetType: "audio", mimeType: "audio/mpeg" };
  clearPracticeMediaMemory();
  let downloads = 0;
  const fetcher = async (url) => {
    if (url === audio.downloadUrl) return Response.json({
      signedUrl: refreshed, remoteFingerprint: audio.remoteFingerprint,
    });
    downloads++;
    return new Response("audio fixture");
  };
  const resolutions = await Promise.all([1, 2].map(() => resolvePracticeAsset(audio, { memory: "download", fetcher })));
  assert.equal(downloads, 1, "simultaneous media loads share one full transfer");
  assert.ok(resolutions.every((source) => source.url.startsWith("blob:")));
  const changedDuringReopen = await resolvePracticeAsset(audio, {
    memory: "reuse",
    fetcher: async () => Response.json({ signedUrl: refreshed, remoteFingerprint: "different" }),
  }).catch((error) => error);
  assert.match(changedDuringReopen.message, /offline_asset_revision_changed/u);
  assert.equal(readPracticeMediaMemory(audio), null);
  clearPracticeMediaMemory();
  await assert.rejects(fetch(resolutions[0].url), "invalidation revokes active memory URLs");
  resolutions.forEach((source) => source.release());

  let complete;
  const pending = retainPracticeMediaInMemory(audio, () => new Promise((resolve) => { complete = resolve; }));
  clearPracticeMediaMemory();
  complete(new Blob(["late data"]));
  await assert.rejects(pending, /abort/i);
  assert.equal(readPracticeMediaMemory(audio), null);
  const fullSize = new Blob([new Uint8Array(practiceMediaMemoryFileLimit)]);
  const files = Array.from({ length: 5 }, (_, index) => ({ ...audio, assetId: `file-${index}` }));
  for (const file of files.slice(0, 4)) await retainPracticeMediaInMemory(file, async () => fullSize);
  assert.equal(readPracticeMediaMemory(files[0]), fullSize);
  await retainPracticeMediaInMemory(files[4], async () => fullSize);
  assert.equal(readPracticeMediaMemory(files[1]), null, "the memory cap evicts the least recently used file");
  assert.equal(readPracticeMediaMemory(files[0]), fullSize);
  assert.equal(await retainPracticeMediaInMemory(audio, async () => new Blob([fullSize, "extra"])), null);
} finally {
  Date.now = realNow;
  clearPracticeMediaMemory();
}
console.log("Practice media memory: authenticated reuse, revision and scope isolation, expiry, bounded eviction and revocation PASS.");

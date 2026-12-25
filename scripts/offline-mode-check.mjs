import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { build } from "esbuild";
import { IDBKeyRange, indexedDB } from "fake-indexeddb";

Object.defineProperty(globalThis, "crypto", {
  configurable: true,
  value: webcrypto,
});
Object.defineProperty(globalThis, "indexedDB", {
  configurable: true,
  value: indexedDB,
});
Object.defineProperty(globalThis, "IDBKeyRange", { configurable: true, value: IDBKeyRange });

const assetStore = await importBundled("lib/offline/asset-store.ts");
const assetResolver = await importBundled("lib/offline/asset-resolver.ts");
const automaticSync = await importBundled("lib/offline/automatic-sync.ts");
const verification = await importBundled("lib/offline/verification.ts");
const database = await importBundled("lib/offline/database.ts");
const formatBytes = await importBundled("lib/offline/format-bytes.ts");
const keys = await importBundled("lib/offline/keys.ts");
const metadata = await importBundled("lib/offline/metadata-store.ts");
const pieceCacheCleanup = await importBundled("lib/offline/piece-cache-cleanup.ts");
const renderablePackages = await importBundled("lib/offline/renderable-piece-packages.ts");
const offlineTypes = await importBundled("lib/offline/types.ts");
const { isOfflinePiecePackageManifest } = await importBundled("lib/offline/package-manifest.ts");
const syncManager = await importBundled("lib/offline/sync-manager.ts");
const pwa = await importBundled("lib/pwa.ts");

async function refreshAndSync(partition, fetcher) {
  const verified = await verification.verifyOfflinePartition(partition, { fetcher });
  assert.equal(verified.kind, "verified");
  return automaticSync.refreshAndSyncAutomaticOfflinePieces(verified.envelope, partition, undefined, fetcher);
}

assert.equal(formatBytes.formatOfflineBytes(9_000_000, "en-GB"), "9 MB");
assert.equal(formatBytes.formatOfflineBytes(10_700_000_000, "en-GB"), "10.7 GB");
assert.equal(formatBytes.formatOfflineBytes(10_700_000_000, "de-DE"), "10,7 GB");

const userA = "10000000-0000-4000-8000-000000000001";
const userB = "10000000-0000-4000-8000-000000000002";
const organizationA = "00000000-0000-0000-0000-000000000001";
const organizationB = "20000000-0000-4000-8000-000000000002";
const membershipA = "30000000-0000-4000-8000-000000000001";
const membershipB = "30000000-0000-4000-8000-000000000002";
const ensembleA = "40000000-0000-4000-8000-000000000001";
const pieceA = "50000000-0000-4000-8000-000000000001";
const packageKey = offlineTypes.offlinePackageKey({
  ensembleId: ensembleA,
  membershipId: membershipA,
  organizationId: organizationA,
  pieceId: pieceA,
  userId: userA,
});
const plaintext = new TextEncoder().encode("protected choir material").buffer;
const now = new Date();
const partition = {
  membershipId: membershipA,
  organizationId: organizationA,
  userId: userA,
};
const envelope = {
  authority: {
    expiresAt: new Date(now.getTime() + 60_000).toISOString(),
    validatedAt: now.toISOString(),
  },
  data: {
    calendarItems: [],
    generatedAt: now.toISOString(),
    pieces: [],
    practiceAssignments: [],
    recentRehearsals: [],
    upcomingRehearsals: [],
  },
  generatedAt: now.toISOString(),
  organizationId: organizationA,
  partition: { membershipId: membershipA, userId: userA },
  schemaVersion: 7,
};
assert.equal(pwa.isOfflineSnapshotEnvelope(envelope), true);
assert.equal(pwa.isOfflineSnapshotEnvelope({ ...envelope, schemaVersion: 6 }), false);

const offlineAssignment = {
  audienceNames: [],
  audienceScope: "all",
  description: null,
  dueAt: now.toISOString(),
  ensembleId: ensembleA,
  id: "assignment-1",
  pieceTitle: null,
  title: "Practice task",
  workedOn: true,
};
assert.equal(pwa.isOfflineSnapshotEnvelope({
  ...envelope,
  data: { ...envelope.data, practiceAssignments: [offlineAssignment] },
}), true);
const legacyOfflineAssignment = { ...offlineAssignment };
delete legacyOfflineAssignment.workedOn;
assert.equal(pwa.isOfflineSnapshotEnvelope({
  ...envelope,
  data: { ...envelope.data, practiceAssignments: [legacyOfflineAssignment] },
}), false);

const assignmentDeadline = Date.parse("2026-09-14T12:00:00.000Z");
assert.equal(pwa.isOfflinePracticeAssignmentVisible({
  workedOn: false,
  dueAt: "2026-09-14T11:59:00.000Z",
}, assignmentDeadline), true);
assert.equal(pwa.isOfflinePracticeAssignmentVisible({
  workedOn: true,
  dueAt: "2026-09-14T12:01:00.000Z",
}, assignmentDeadline), true);
assert.equal(pwa.isOfflinePracticeAssignmentVisible({
  workedOn: true,
  dueAt: "2026-09-14T12:00:00.000Z",
}, assignmentDeadline), false);
assert.equal(pwa.isOfflinePracticeAssignmentVisible({
  workedOn: true,
  dueAt: null,
}, assignmentDeadline), true);

assert.equal(
  await assetResolver.loadRemotePracticeAssetUrl("/fixture", async () =>
    Response.json({ signedUrl: "http://127.0.0.1:54321/storage/v1/object/sign/fixture" })
  ),
  "http://127.0.0.1:54321/storage/v1/object/sign/fixture",
);
await assert.rejects(
  assetResolver.loadRemotePracticeAssetUrl("/fixture", async () =>
    Response.json({ signedUrl: "http://storage.example.test/private-object" })
  ),
  /offline_asset_url_invalid/u,
);

await database.clearOfflineDatabaseContents();
await metadata.storeOfflineSnapshot(envelope, partition);

// Retention applies to new snapshots and also physically trims legacy snapshots
// without renewing their offline authorization.
const rehearsal = (day) => ({
  archiveSummary: null, audienceNames: [], audienceScope: "all",
  correctionNotes: null, endsAt: null, homeworkNotes: null,
  ensembleId: ensembleA, id: `70000000-0000-4000-8000-${String(day).padStart(12, "0")}`,
  isCancelled: false, location: null, pieces: [], plannedNotes: null,
  practiceSections: [], startsAt: `2026-09-${String(day).padStart(2, "0")}T18:00:00Z`,
  type: "rehearsal", workedOnNotes: null,
});
const oversizedEnvelope = {
  ...envelope,
  data: { ...envelope.data,
    upcomingRehearsals: [rehearsal(20), rehearsal(10), rehearsal(15)],
    recentRehearsals: [rehearsal(1), rehearsal(8), rehearsal(3)],
  },
};
await metadata.storeOfflineSnapshot(oversizedEnvelope, partition);
const trimmed = await metadata.readOfflineSnapshot(partition);
assert.deepEqual(trimmed.data.upcomingRehearsals, [rehearsal(10)]);
assert.deepEqual(trimmed.data.recentRehearsals, [rehearsal(8)]);
assert.deepEqual(trimmed.authority, envelope.authority);
assert.equal(oversizedEnvelope.data.upcomingRehearsals.length, 3);
await database.withOfflineTransaction([offlineTypes.offlineStoreNames.snapshots], "readwrite", async (tx) => {
  await database.idbRequest(tx.objectStore(offlineTypes.offlineStoreNames.snapshots).put({
    envelope: oversizedEnvelope, scopeKey: offlineTypes.offlineScopeKey(partition), updatedAt: envelope.generatedAt,
  }));
});
assert.deepEqual((await metadata.readOfflineSnapshot(partition)).data, trimmed.data);
const persisted = await database.withOfflineTransaction([offlineTypes.offlineStoreNames.snapshots], "readonly", (tx) =>
  database.idbRequest(tx.objectStore(offlineTypes.offlineStoreNames.snapshots).get(offlineTypes.offlineScopeKey(partition))));
assert.deepEqual(persisted.envelope, trimmed);
assert.equal(persisted.updatedAt, envelope.generatedAt);
assert.equal(await metadata.readOfflineSnapshot(partition, now.getTime() + 60_001), null);
await metadata.storeOfflineSnapshot(envelope, partition);

const descriptorV1 = descriptor({
  assetId: "60000000-0000-4000-8000-000000000001",
  fingerprint: "revision-1",
});
const manifestV1 = await assetStore.storeEncryptedOfflineAsset({
  descriptor: descriptorV1,
  packageKeys: [packageKey],
  plaintext,
});
assert.equal(manifestV1.status, "ready");
assert.equal(manifestV1.size, plaintext.byteLength);

const persistedV1 = await rawOfflineRecords();
assert.equal(persistedV1.manifests.length, 1);
assert.equal(persistedV1.assets.length, 1);
const encryptedBytes = new Uint8Array(
  await persistedV1.assets[0].ciphertext.arrayBuffer(),
);
assert.notDeepEqual(encryptedBytes, new Uint8Array(plaintext));
assert.ok(encryptedBytes.byteLength > plaintext.byteLength);

const decryptedV1 = await assetStore.readEncryptedOfflineAsset(descriptorV1);
assert.deepEqual(new Uint8Array(decryptedV1.plaintext), new Uint8Array(plaintext));
assert.equal(await assetStore.isOfflineAssetReady(descriptorV1), true);

const descriptorV2 = { ...descriptorV1, remoteFingerprint: "revision-2" };
assert.equal(await assetStore.isOfflineAssetReady(descriptorV2), false);
assert.equal(await assetStore.readEncryptedOfflineAsset(descriptorV2), null);

await assert.rejects(
  assetStore.storeEncryptedOfflineAsset({
    descriptor: { ...descriptorV1, expectedSize: plaintext.byteLength + 1 },
    packageKeys: [packageKey],
    plaintext,
  }),
  /offline_asset_size_mismatch/u,
);
assert.equal((await rawOfflineRecords()).manifests.length, 1);

const manifestV2 = await assetStore.storeEncryptedOfflineAsset({
  descriptor: descriptorV2,
  packageKeys: [packageKey],
  plaintext,
});
assert.equal(manifestV2.remoteFingerprint, "revision-2");
const persistedV2 = await rawOfflineRecords();
assert.equal(persistedV2.manifests.length, 1);
assert.equal(persistedV2.assets.length, 1);
assert.equal(persistedV2.manifests[0].localStorageKey, manifestV2.localStorageKey);

let remoteUrlRequests = 0;
let revokedObjectUrls = 0;
const localResolution = await assetResolver.resolvePracticeAsset(
  {
    ...descriptorV2,
    downloadUrl: "/authorized-lazy-url",
    title: "Local asset",
  },
  {
    initialUrl: "https://storage.invalid/ephemeral-only",
    createObjectUrl: () => "blob:local-asset",
    loadRemoteUrl: async () => {
      remoteUrlRequests += 1;
      throw new Error("remote URL must not be requested");
    },
    revokeObjectUrl: () => {
      revokedObjectUrls += 1;
    },
  },
);
assert.equal(localResolution.source, "local");
assert.equal(localResolution.url, "blob:local-asset");
assert.equal(remoteUrlRequests, 0);
assert.ok(!JSON.stringify(await rawOfflineRecords()).includes("ephemeral-only"));
localResolution.release();
assert.equal(revokedObjectUrls, 1);

const remoteResolution = await assetResolver.resolvePracticeAsset(
  {
    ...descriptorV2,
    downloadUrl: "/authorized-lazy-url",
    remoteFingerprint: "revision-3",
    title: "Remote asset",
  },
  {
    loadRemoteUrl: async () => {
      remoteUrlRequests += 1;
      if (remoteUrlRequests === 1) throw new Error("offline signing unavailable");
      return "https://storage.invalid/signed";
    },
  },
);
assert.equal(remoteResolution.source, "remote");
assert.equal(remoteUrlRequests, 2);

await assert.rejects(
  assetResolver.resolvePracticeAsset(
    {
      ...descriptorV2,
      downloadUrl: "/authorized-lazy-url",
      remoteFingerprint: "revision-not-local",
      title: "Local-only asset",
    },
    {
      allowRemote: false,
      loadRemoteUrl: async () => {
        remoteUrlRequests += 1;
        return "https://storage.invalid/forbidden";
      },
    },
  ),
  /offline_asset_unavailable/u,
);
assert.equal(remoteUrlRequests, 2);

const foreignUserDescriptor = {
  ...descriptorV2,
  membershipId: membershipB,
  userId: userB,
};
const foreignOrganizationDescriptor = {
  ...descriptorV2,
  organizationId: organizationB,
};
assert.equal(await assetStore.readEncryptedOfflineAsset(foreignUserDescriptor), null);
assert.equal(
  await assetStore.readEncryptedOfflineAsset(foreignOrganizationDescriptor),
  null,
);

await keys.deleteOfflineKeyRecord(userA);
await assert.rejects(
  assetStore.readEncryptedOfflineAsset(descriptorV2),
  /offline_asset_integrity_failed/u,
);

await database.clearOfflineDatabaseContents();
await metadata.storeOfflineSnapshot(envelope, partition);
const groupId = "70000000-0000-4000-8000-000000000001";
const groupDescriptors = [
  descriptor({
    assetId: "60000000-0000-4000-8000-000000000011",
    fingerprint: "group-track-1",
    groupId,
  }),
  descriptor({
    assetId: "60000000-0000-4000-8000-000000000012",
    fingerprint: "group-track-2",
    groupId,
  }),
];
const staged = [];
for (const groupDescriptor of groupDescriptors) {
  staged.push(await assetStore.stageEncryptedOfflineAsset({
    descriptor: groupDescriptor,
    packageKeys: [packageKey],
    plaintext,
  }));
}
await assert.rejects(
  assetStore.activateStagedOfflineAssets(
    [staged[0].stagingKey],
    {
      logicalGroupId: groupId,
      manifestKeys: staged.map((entry) => entry.manifestKey),
    },
  ),
  /offline_asset_group_incomplete/u,
);
assert.equal(await assetStore.isOfflineAssetReady(groupDescriptors[0]), false);
assert.equal(await assetStore.isOfflineAssetReady(groupDescriptors[1]), false);

await assetStore.activateStagedOfflineAssets(
  staged.map((entry) => entry.stagingKey),
  {
    logicalGroupId: groupId,
    manifestKeys: staged.map((entry) => entry.manifestKey),
  },
);
assert.equal(await assetStore.isOfflineAssetReady(groupDescriptors[0]), true);
assert.equal(await assetStore.isOfflineAssetReady(groupDescriptors[1]), true);

const replacementDescriptors = groupDescriptors.map((item, index) => ({
  ...item,
  downloadUrl: `/lazy/group-${index + 1}`,
  remoteFingerprint: `replacement-${index + 1}`,
  title: `Track ${index + 1}`,
}));
const failedStages = [];
for (const replacement of replacementDescriptors.slice(0, 1)) {
  failedStages.push(await assetStore.stageEncryptedOfflineAsset({
    descriptor: replacement,
    packageKeys: [packageKey],
    plaintext,
  }));
}
await assert.rejects(
  assetStore.activateStagedOfflineAssets(
    failedStages.map((entry) => entry.stagingKey),
    {
      logicalGroupId: groupId,
      manifestKeys: replacementDescriptors.map(offlineTypes.offlineManifestKey),
    },
  ),
  /offline_asset_group_incomplete/u,
);
assert.equal(await assetStore.isOfflineAssetReady(groupDescriptors[0]), true);
assert.equal(await assetStore.isOfflineAssetReady(replacementDescriptors[0]), false);
await assetStore.discardStagedOfflineAssets(
  failedStages.map((entry) => entry.stagingKey),
);

await database.clearOfflineDatabaseContents();
await metadata.storeOfflineSnapshot(envelope, partition);
const syncAssets = groupDescriptors.map((item, index) => ({
  ...item,
  downloadUrl: `/lazy/sync-${index + 1}`,
  remoteFingerprint: `sha256:${String(index + 1).repeat(64)}`,
  title: `Sync track ${index + 1}`,
}));
const syncManifest = {
  entitlementFingerprint: `sha256:${"a".repeat(64)}`,
  assets: syncAssets,
  ensembleId: ensembleA,
  generatedAt: new Date().toISOString(),
  measureMaps: [],
  membershipId: membershipA,
  mixerSets: [{
    assetIds: syncAssets.map((asset) => asset.assetId),
    id: groupId,
    mapEntries: [],
    measureMapId: null,
    name: "Default set",
    tracks: syncAssets.map((asset, index) => ({
      assetId: asset.assetId,
      durationSeconds: 10,
      id: `80000000-0000-4000-8000-00000000000${index + 1}`,
      label: asset.title,
      role: index === 0 ? "voice" : "accompaniment",
      voiceGroupId: index === 0
        ? "90000000-0000-4000-8000-000000000001"
        : null,
      voiceGroupLabel: index === 0 ? "Soprano" : null,
    })),
  }],
  organizationId: organizationA,
  packageVersion: 1,
  piece: {
    composer: null,
    id: pieceA,
    practiceNote: null,
    slug: "piece-a",
    status: "ready",
    title: "Piece A",
  },
  practiceSections: [],
  userId: userA,
};
let failSecondSyncTrack = true;
let signingBatches = 0;
const replacementAssetId = "60000000-0000-4000-8000-000000000099";
const replacementFingerprint = `sha256:${"9".repeat(64)}`;
const syncFetcher = async (input, init) => {
  const url = typeof input === "string" ? input : input.url;
  if (url.endsWith("/offline-assets/batch")) {
    signingBatches++;
    assert.equal(init.method, "POST");
    assert.equal(init.cache, "no-store");
    const { userId, membershipId, assets } = JSON.parse(init.body);
    assert.equal(userId, userA);
    assert.equal(membershipId, membershipA);
    assert.deepEqual(assets.map((item) => item.assetId), syncAssets.map((item) => item.assetId));
    return Response.json({ assets: assets.map((item, index) => ({
      ...item, signedUrl: `https://storage.invalid/lazy/sync-${index + 1}`,
    })) });
  }
  if (url.startsWith("/lazy/")) {
    return Response.json({ signedUrl: `https://storage.invalid${url}`, remoteFingerprint: replacementFingerprint });
  }
  if (url.endsWith("sync-2") && failSecondSyncTrack) {
    return new Response(null, { status: 503 });
  }
  return new Response(plaintext, {
    headers: { "content-length": String(plaintext.byteLength) },
  });
};
await assert.rejects(
  syncManager.syncOfflinePiecePackage({
    fetcher: syncFetcher,
    manifest: syncManifest,
    source: "manual",
  }),
  /offline_asset_download_failed/u,
);
assert.equal(await assetStore.isOfflineAssetReady(syncAssets[0]), false);
assert.equal(await assetStore.isOfflineAssetReady(syncAssets[1]), false);
assert.equal((await metadata.readOfflinePackage(packageKey)).status, "error");
assert.equal(signingBatches, 1, "two missing mixer tracks use a single signing request");

const requested = syncAssets.map(({ assetId, remoteFingerprint }) => ({
  assetId, remoteFingerprint, signedUrl: "https://storage.invalid/track",
}));
for (const assets of [
  requested.slice(0, 1),
  [requested[0], requested[0]],
  [requested[0], { ...requested[1], remoteFingerprint: requested[0].remoteFingerprint }],
  [requested[0], { ...requested[1], signedUrl: "http://insecure.invalid/track" }],
]) {
  let requests = 0;
  await assert.rejects(syncManager.syncOfflinePiecePackage({
    fetcher: async () => { requests++; return Response.json({ assets }); },
    manifest: syncManifest, source: "manual",
  }), /offline_asset_url_invalid/u);
  assert.equal(requests, 1, "validate every signature before downloading any object");
}

const largeSet = Array.from({ length: 17 }, (_, i) => ({
  ...syncAssets[0],
  assetId: `60000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`,
  downloadUrl: `/single/${i}`,
}));
const batchSizes = [];
let downloaded = 0;
for await (const file of assetResolver.downloadPieceAssets(largeSet, async (url, init) => {
  if (init?.method === "POST") {
    const { assets } = JSON.parse(init.body);
    batchSizes.push(assets.length);
    return Response.json({ assets: assets.map((item) => ({
      ...item, signedUrl: `https://storage.invalid/${item.assetId}`,
    })) });
  }
  if (url === "/single/16") {
    batchSizes.push(1);
    return Response.json({ remoteFingerprint: largeSet[16].remoteFingerprint, signedUrl: "https://storage.invalid/last" });
  }
  return new Response(plaintext);
})) {
  assert.equal(file.descriptor, largeSet[downloaded++]);
}
assert.equal(downloaded, 17);
assert.deepEqual(batchSizes, [16, 1]);
await assert.rejects(assetResolver.downloadPieceAssets(
  [syncAssets[0], { ...syncAssets[1], userId: userB }], async () => assert.fail("mixed scope"),
).next(), /offline_asset_scope_invalid/u);
await assert.rejects(assetResolver.downloadPracticeAssetBytes(syncAssets[0], async () =>
  Response.json({ signedUrl: "https://storage.invalid/track", remoteFingerprint: "stale" })
), /offline_asset_revision_changed/u);

failSecondSyncTrack = false;
const resumedPackage = await syncManager.syncOfflinePiecePackage({
  fetcher: syncFetcher,
  manifest: syncManifest,
  source: "manual",
});
assert.equal(resumedPackage.status, "ready");
assert.equal(
  resumedPackage.manifest.mixerSets[0].tracks[0].voiceGroupLabel,
  "Soprano",
);
assert.equal(await assetStore.isOfflineAssetReady(syncAssets[0]), true);
assert.equal(await assetStore.isOfflineAssetReady(syncAssets[1]), true);

const replacementManifest = {
  ...syncManifest,
  assets: syncAssets.map((asset, index) => ({
    ...asset,
    remoteFingerprint: `sha256:${String(index + 3).repeat(64)}`,
  })),
};
failSecondSyncTrack = true;
await assert.rejects(
  syncManager.syncOfflinePiecePackage({
    fetcher: syncFetcher,
    manifest: replacementManifest,
    source: "manual",
  }),
  /offline_asset_download_failed/u,
);
const retainedPackage = await metadata.readOfflinePackage(packageKey);
assert.equal(retainedPackage.status, "ready");
assert.equal(
  retainedPackage.manifest.assets[0].remoteFingerprint,
  syncManifest.assets[0].remoteFingerprint,
);
assert.equal(await assetStore.isOfflineAssetReady(syncAssets[0]), true);
assert.equal(await assetStore.isOfflineAssetReady(syncAssets[1]), true);

failSecondSyncTrack = false;
const updatedPackage = await syncManager.syncOfflinePiecePackage({
  fetcher: syncFetcher,
  manifest: replacementManifest,
  source: "manual",
});
assert.equal(updatedPackage.status, "ready");
assert.equal(
  updatedPackage.manifest.assets[0].remoteFingerprint,
  replacementManifest.assets[0].remoteFingerprint,
);
assert.equal(await assetStore.isOfflineAssetReady(syncAssets[0]), false);
assert.equal(
  await assetStore.isOfflineAssetReady(replacementManifest.assets[0]),
  true,
);

const replacementAsset = {
  ...replacementManifest.assets[0],
  assetId: replacementAssetId,
  remoteFingerprint: replacementFingerprint,
};
const assetIdReplacementManifest = {
  ...replacementManifest,
  assets: [replacementAsset, replacementManifest.assets[1]],
  mixerSets: replacementManifest.mixerSets.map((set) => ({
    ...set,
    assetIds: [replacementAssetId, replacementManifest.assets[1].assetId],
    tracks: set.tracks.map((track, index) => index === 0
      ? { ...track, assetId: replacementAssetId }
      : track),
  })),
};
const assetIdUpdatedPackage = await syncManager.syncOfflinePiecePackage({
  fetcher: syncFetcher,
  manifest: assetIdReplacementManifest,
  source: "manual",
});
assert.equal(assetIdUpdatedPackage.status, "ready");
assert.equal(await assetStore.isOfflineAssetReady(replacementManifest.assets[0]), false);
assert.equal(await assetStore.isOfflineAssetReady(replacementAsset), true);
const afterAssetIdReplacement = await rawOfflineRecords();
assert.equal(afterAssetIdReplacement.manifests.length, 2);
assert.equal(afterAssetIdReplacement.assets.length, 2);

const evictedManifest = afterAssetIdReplacement.manifests.find(
  (entry) => entry.assetId === replacementAssetId,
);
assert.ok(evictedManifest);
await deleteRawOfflineAsset(evictedManifest.localStorageKey);
assert.equal(await assetStore.isOfflineAssetReady(replacementAsset), false);
let evictionRemoteRequests = 0;
await assert.rejects(
  assetResolver.resolvePracticeAsset(replacementAsset, {
    allowRemote: false,
    loadRemoteUrl: async () => {
      evictionRemoteRequests += 1;
      return "https://storage.invalid/forbidden";
    },
  }),
  /offline_asset_unavailable/u,
);
assert.equal(evictionRemoteRequests, 0);

await metadata.storeOfflineSnapshot(envelope, partition);
assert.deepEqual(await metadata.readOfflineSnapshot(partition), envelope);
assert.equal(
  await metadata.readOfflineSnapshot(partition, now.getTime() + 61_000),
  null,
);

await metadata.storeOfflinePackage({
  ...partition,
  ensembleId: ensembleA,
  error: null,
  manifest: {
    ...partition,
    assets: [],
    ensembleId: ensembleA,
    generatedAt: now.toISOString(),
    measureMaps: [],
    mixerSets: [],
    packageVersion: 1,
    piece: {
      composer: null,
      id: pieceA,
      practiceNote: null,
      slug: "piece-a",
      status: "ready",
      title: "Piece A",
    },
    practiceSections: [],
  },
  packageKey,
  pieceId: pieceA,
  pieceTitle: "Piece A",
  size: plaintext.byteLength * 2,
  sources: ["manual"],
  status: "ready",
  updatedAt: now.toISOString(),
});
assert.deepEqual(
  (await metadata.listOfflinePackages(userA)).map((record) => record.packageKey),
  [packageKey],
);
assert.deepEqual(await metadata.listOfflinePackages(userB), []);

const packageApiUrl = `/api/o/${organizationA}/e/${ensembleA}/pieces/${pieceA}/offline-package`;
const assetApiPrefix = `/api/o/${organizationA}/e/${ensembleA}/pieces/${pieceA}/offline-assets/`;
const authorizedManifest = {
  ...syncManifest,
  assets: syncManifest.assets.map((asset) => ({
    ...asset,
    downloadUrl: `/api/o/${organizationA}/e/${ensembleA}/pieces/${pieceA}/offline-assets/${asset.assetId}`,
  })),
  piece: {
    ...syncManifest.piece,
    status: "in_progress",
  },
};
let currentAutomaticManifest = authorizedManifest;
const xmlAssetId = "60000000-0000-4000-8000-000000000099";
const xmlManifest = { ...authorizedManifest,
  assets: [...authorizedManifest.assets, { ...authorizedManifest.assets[0], assetId: xmlAssetId, assetType: "musicxml", logicalGroupId: null,
    downloadUrl: `${assetApiPrefix}${xmlAssetId}` }],
  musicXmlPlaybackAssetIds: [xmlAssetId],
  musicXmlPlaybackMappings: { [xmlAssetId]: { tutti: { role: "ensemble", voiceGroupId: null } } },
  musicXmlPlaybackTempoSettings: { [xmlAssetId]: { defaultTempoBpm: 80, minTempoBpm: 60, maxTempoBpm: 90 } },
};
assert(isOfflinePiecePackageManifest(xmlManifest), "saved MusicXML tempo and Ensemble metadata is accepted");
assert(isOfflinePiecePackageManifest(authorizedManifest), "older packages without tempo metadata remain valid");
assert.equal(isOfflinePiecePackageManifest({ ...authorizedManifest, guidedPractice: { assetIds: [authorizedManifest.assets[0].assetId], sectionIds: [] } }), true);
for (const guidedPractice of [null, { assetIds: [pieceA], sectionIds: [] }, { assetIds: [], sectionIds: [pieceA] }, { assetIds: "all", sectionIds: [] }]) {
  assert.equal(isOfflinePiecePackageManifest({ ...authorizedManifest, guidedPractice }), false);
}
for (const tempo of [{ defaultTempoBpm: 100, minTempoBpm: 60, maxTempoBpm: 90 },
  { defaultTempoBpm: 80, minTempoBpm: 100, maxTempoBpm: 90 }, { defaultTempoBpm: "80", minTempoBpm: 60, maxTempoBpm: 90 },
  { defaultTempoBpm: 80, minTempoBpm: 20, maxTempoBpm: 200 }]) {
  assert(!isOfflinePiecePackageManifest({ ...xmlManifest, musicXmlPlaybackTempoSettings: { [xmlAssetId]: tempo } }));
}
assert(!isOfflinePiecePackageManifest({ ...xmlManifest, musicXmlPlaybackTempoSettings: { [pieceA]: xmlManifest.musicXmlPlaybackTempoSettings[xmlAssetId] } }),
  "tempo metadata cannot refer to another asset");
let automaticObjectDownloads = 0;
const automaticFetcher = async (input, init) => {
  const url = typeof input === "string" ? input : input.url;
  if (url === packageApiUrl) return Response.json(currentAutomaticManifest);
  if (url === `${assetApiPrefix}batch`) {
    const { assets } = JSON.parse(init.body);
    return Response.json({ assets: assets.map((item) => ({
      ...item, signedUrl: `https://storage.invalid${assetApiPrefix}${item.assetId}`,
    })) });
  }
  if (url.startsWith(assetApiPrefix)) {
    const asset = currentAutomaticManifest.assets.find((item) => item.downloadUrl === url);
    return Response.json({ signedUrl: `https://storage.invalid${url}`, remoteFingerprint: asset.remoteFingerprint });
  }
  if (url.startsWith("https://storage.invalid/api/")) {
    automaticObjectDownloads += 1;
    return new Response(plaintext, {
      headers: { "content-length": String(plaintext.byteLength) },
    });
  }
  throw new Error(`unexpected automatic request: ${url}`);
};
const activeEnvelope = {
  ...envelope,
  data: {
    ...envelope.data,
    pieces: [{
      composer: null,
      ensembleIds: [ensembleA],
      id: pieceA,
      status: "in_progress",
      tags: [],
      title: "Piece A",
    }],
  },
};
const firstAutomaticSync = syncManager.syncAutomaticOfflinePieces(
  activeEnvelope,
  automaticFetcher,
);
const joinedAutomaticSync = syncManager.syncAutomaticOfflinePieces(
  activeEnvelope,
  automaticFetcher,
);
assert.equal(joinedAutomaticSync, firstAutomaticSync);
assert.deepEqual(await firstAutomaticSync, {
  failedPieces: 0,
  syncedPieces: 1,
  totalPieces: 1,
});
const initialAutomaticDownloads = automaticObjectDownloads;
await syncManager.syncAutomaticOfflinePieces(activeEnvelope, automaticFetcher);
assert.equal(automaticObjectDownloads, initialAutomaticDownloads, "unchanged active files are not downloaded again");
assert.deepEqual(
  (await metadata.readOfflinePackage(packageKey)).sources,
  ["automatic", "manual"],
);
await syncManager.removeOfflinePieceSource(packageKey, "manual");
assert.deepEqual(
  (await metadata.readOfflinePackage(packageKey)).sources,
  ["automatic"],
);

await metadata.deleteOfflineSnapshot(partition);
assert.equal(await metadata.readOfflineSnapshot(partition), null);
const offlineDataUrl =
  `/api/o/${organizationA}/pwa/offline-data?user=${userA}&partition=${membershipA}`;
let snapshotRequests = 0;
let manifestRequests = 0;
const onDemandFetcher = async (input, init) => {
  const url = typeof input === "string" ? input : input.url;
  if (url === packageApiUrl) manifestRequests += 1;
  if (url === offlineDataUrl) {
    snapshotRequests += 1;
    return Response.json(activeEnvelope);
  }
  return automaticFetcher(input, init);
};
assert.deepEqual(
  await refreshAndSync(
    partition,
    onDemandFetcher,
  ),
  { failedPieces: 0, syncedPieces: 1, totalPieces: 1 },
);
assert.equal(snapshotRequests, 1);
assert.equal(manifestRequests, 1, "reconciliation and refresh share one manifest");
await refreshAndSync(partition, onDemandFetcher);
assert.equal(manifestRequests, 2, "each new pass fetches a fresh manifest");
await assert.rejects(syncManager.loadPieceManifestForSync(
  { ...partition, ensembleId: ensembleA, pieceId: pieceA },
  automaticFetcher,
  new Map([[packageKey, { ...currentAutomaticManifest, membershipId: membershipB }]]),
), /offline_package_refresh_invalid/u);
assert.deepEqual(await metadata.readOfflineSnapshot(partition), activeEnvelope);

await assert.rejects(
  refreshAndSync(
    partition,
    async (input) => {
      const url = typeof input === "string" ? input : input.url;
      return url === offlineDataUrl
        ? Response.json(activeEnvelope)
        : new Response(null, { status: 503 });
    },
  ),
  /offline_package_entitlement_unreachable/u,
);

currentAutomaticManifest = {
  ...authorizedManifest,
  piece: { ...authorizedManifest.piece, status: "ready" },
};
await syncManager.syncAutomaticOfflinePieces(envelope, automaticFetcher);
const automaticallyRetained = await metadata.readOfflinePackage(packageKey);
assert.deepEqual(automaticallyRetained.sources, ["automatic"]);
assert.equal(automaticallyRetained.status, "ready");
assert.equal(automaticallyRetained.manifest.piece.status, "in_progress", "former active packages are not redownloaded");
assert.ok(automaticallyRetained.inactiveSince);
assert.equal(await assetStore.isOfflineAssetReady(authorizedManifest.assets[0]), true);
assert.equal(await assetStore.isOfflineAssetReady(authorizedManifest.assets[1]), true);
assert.deepEqual(
  await syncManager.syncAutomaticOfflinePieces(envelope, automaticFetcher),
  { failedPieces: 0, syncedPieces: 0, totalPieces: 0 },
);
assert.deepEqual(
  (await metadata.readOfflinePackage(packageKey)).sources,
  ["automatic"],
);

// Manually pinned former-active pieces still follow remote revisions.
await syncManager.syncOfflinePiecePackage({ manifest: authorizedManifest, source: "manual", fetcher: automaticFetcher });
assert.deepEqual((await metadata.readOfflinePackage(packageKey)).sources, ["automatic", "manual"]);
// Retained maintenance works for both active and inactive pieces.
  for (const snapshot of [envelope, activeEnvelope]) {
  const previous = await metadata.readOfflinePackage(packageKey);
  const before = await rawOfflineRecords();
  const unchangedTrack = before.manifests.find((entry) => entry.assetId === previous.manifest.assets[1].assetId);
  const next = { ...previous.manifest, assets: previous.manifest.assets.map((asset, index) => index === 0
    ? { ...asset, remoteFingerprint: `sha256:${"b".repeat(63)}${snapshot === envelope ? "1" : "2"}` }
    : asset) };
  currentAutomaticManifest = next;
  const downloads = automaticObjectDownloads;
  await syncManager.syncAutomaticOfflinePieces(snapshot, automaticFetcher);
  assert.equal(automaticObjectDownloads, downloads + 1);
  const saved = await metadata.readOfflinePackage(packageKey);
  assert.ok(saved.sources.includes("manual"));
  assert.equal(saved.error, null);
  assert.equal(await assetStore.isOfflineAssetReady(next.assets[0]), true);
  const after = await rawOfflineRecords();
  assert.equal(after.manifests.find((entry) => entry.assetId === next.assets[1].assetId).localStorageKey,
    unchangedTrack.localStorageKey, "unchanged mixer ciphertext is reused across the atomic commit");
  await syncManager.syncAutomaticOfflinePieces(snapshot, automaticFetcher);
  assert.equal(automaticObjectDownloads, downloads + 1, "unchanged retained package needs no Storage access");
}

const validBeforeFailure = await metadata.readOfflinePackage(packageKey);
const bytesBeforeFailure = await rawOfflineRecords();
currentAutomaticManifest = { ...validBeforeFailure.manifest,
  assets: validBeforeFailure.manifest.assets.map((asset) => ({ ...asset, remoteFingerprint: `sha256:${"d".repeat(64)}` })) };
const lastGoodSync = "2026-01-01T00:00:00.000Z";
await metadata.storeOfflineLastSyncAt(userA, lastGoodSync);
const failedPin = await syncManager.syncAutomaticOfflinePieces(envelope, async (input, init) =>
  String(input).startsWith("https://storage.invalid/") && String(input).endsWith(currentAutomaticManifest.assets[1].assetId)
    ? new Response(null, { status: 503 }) : automaticFetcher(input, init));
assert.deepEqual(failedPin, { failedPieces: 1, syncedPieces: 0, totalPieces: 1 });
assert.equal((await metadata.readOfflineDeviceSettings(userA)).lastSyncAt, lastGoodSync);
const failedRefresh = await metadata.readOfflinePackage(packageKey);
assert.equal(failedRefresh.status, "ready");
assert.ok(failedRefresh.error, "failed refresh exposes a real recovery state while retaining a ready package");
assert.deepEqual(failedRefresh.manifest, validBeforeFailure.manifest);
assert.deepEqual((await rawOfflineRecords()).manifests.map((entry) => entry.localStorageKey),
  bytesBeforeFailure.manifests.map((entry) => entry.localStorageKey));
for (const asset of validBeforeFailure.manifest.assets) {
  const local = await assetResolver.resolvePracticeAsset(asset, { allowRemote: false });
  assert.equal(local.source, "local", "failed automatic replacement remains usable offline");
  local.release();
}
const beforeDeferred = automaticObjectDownloads;
assert.deepEqual(await syncManager.syncAutomaticOfflinePieces(envelope, automaticFetcher), failedPin);
assert.equal(automaticObjectDownloads, beforeDeferred, "background pin maintenance respects backoff");
await syncManager.syncOfflinePiecePackage({
  manifest: currentAutomaticManifest, source: "manual", fetcher: automaticFetcher,
});
assert.equal(automaticObjectDownloads, beforeDeferred + 2, "explicit recovery bypasses backoff");
assert.equal((await metadata.readOfflinePackage(packageKey)).downloadRetry, undefined);
assert.equal((await metadata.readOfflinePackage(packageKey)).error, null);
assert.ok((await metadata.readOfflinePackage(packageKey)).sources.includes("manual"));
const beforeMetadataFailure = await metadata.readOfflinePackage(packageKey);
const bytesBeforeMetadataFailure = await rawOfflineRecords();
assert.deepEqual(await syncManager.syncAutomaticOfflinePieces(envelope, async () =>
  new Response(JSON.stringify({ error: "offline_package_failed" }), { status: 500 })), failedPin);
assert.ok((await metadata.readOfflinePackage(packageKey)).error, "metadata failure also permits recovery");
assert.equal((await metadata.readOfflinePackage(packageKey)).status, "ready");
assert.deepEqual((await metadata.readOfflinePackage(packageKey)).manifest, beforeMetadataFailure.manifest,
  "file-read failure cannot overwrite the last valid offline manifest");
assert.deepEqual((await rawOfflineRecords()).manifests.map((entry) => entry.localStorageKey),
  bytesBeforeMetadataFailure.manifests.map((entry) => entry.localStorageKey));
assert.deepEqual(await syncManager.syncAutomaticOfflinePieces(envelope, automaticFetcher),
  { failedPieces: 0, syncedPieces: 1, totalPieces: 1 });
assert.notEqual((await metadata.readOfflineDeviceSettings(userA)).lastSyncAt, lastGoodSync);
assert.equal((await metadata.readOfflinePackage(packageKey)).error, null);
console.log("PASS retained freshness: active/inactive, changed-only atomic mixer refresh, unchanged reuse and failure recovery");

const newest = await metadata.readOfflinePackage(packageKey);
const staleQueuedManifest = { ...validBeforeFailure.manifest,
  generatedAt: new Date(Date.parse(newest.manifest.generatedAt) - 1000).toISOString() };
const beforeStaleRequest = automaticObjectDownloads;
await syncManager.removeOfflinePieceSource(packageKey, "manual");
await syncManager.syncRetainedOfflinePiecePackage({ manifest: currentAutomaticManifest, fetcher: automaticFetcher });
assert.equal((await metadata.readOfflinePackage(packageKey)).sources.includes("manual"), false,
  "queued maintenance cannot undo a manual unpin");
await syncManager.syncOfflinePiecePackage({ manifest: staleQueuedManifest, source: "manual", fetcher: automaticFetcher });
assert.deepEqual((await metadata.readOfflinePackage(packageKey)).manifest, newest.manifest,
  "a stale queued manifest cannot roll back a newer package");
assert.ok((await metadata.readOfflinePackage(packageKey)).sources.includes("manual"),
  "an explicit manual save still adds ownership when its manifest is older");
assert.equal(automaticObjectDownloads, beforeStaleRequest);

// If a reused track is evicted between readiness and commit, the transaction
// must roll back even a changed track it already visited.
const nextAtomicManifest = { ...newest.manifest, assets: newest.manifest.assets.map((asset, index) => index === 0
  ? { ...asset, remoteFingerprint: `sha256:${"e".repeat(64)}` } : asset) };
const stagedAtomicTrack = await assetStore.stageEncryptedOfflineAsset({
  descriptor: nextAtomicManifest.assets[0], packageKeys: [packageKey], plaintext,
});
const beforeEviction = await rawOfflineRecords();
await deleteRawOfflineAsset(beforeEviction.manifests.find((entry) => entry.assetId === nextAtomicManifest.assets[1].assetId).localStorageKey);
await assert.rejects(assetStore.commitStagedOfflinePackage({
  record: { ...newest, manifest: nextAtomicManifest },
  requiredGroups: [{ logicalGroupId: nextAtomicManifest.mixerSets[0].id,
    manifestKeys: nextAtomicManifest.assets.map(offlineTypes.offlineManifestKey) }],
  stagingKeys: [stagedAtomicTrack.stagingKey],
}), /offline_asset_ciphertext_missing/u);
assert.deepEqual((await metadata.readOfflinePackage(packageKey)).manifest, newest.manifest);
assert.equal(await assetStore.isOfflineAssetReady(nextAtomicManifest.assets[0]), false);
assert.equal(await assetStore.isOfflineAssetReady(newest.manifest.assets[0]), true);
await assetStore.discardStagedOfflineAssets([stagedAtomicTrack.stagingKey]);
console.log("PASS retained races: unpin ownership, older queued metadata and atomic rollback after reused-track eviction");

await syncManager.removeOfflinePiecePackage(packageKey);
assert.equal((await rawOfflineRecords()).manifests.length, 0);
assert.equal((await rawOfflineRecords()).assets.length, 0);
assert.notEqual(await keys.readOfflineKeyRecord(userA), null);
await database.clearOfflineDatabaseContents();
assert.equal(await keys.readOfflineKeyRecord(userA), null);
assert.deepEqual(await metadata.listOfflinePackages(userA), []);

// Opened non-active assets use the same encrypted store and can be rendered
// by the existing offline piece fallback even when only one file was used.
const openedAsset = { ...authorizedManifest.assets[0], logicalGroupId: null, remoteFingerprint: "opened-v1" };
const secondOpenedAsset = { ...authorizedManifest.assets[1], logicalGroupId: null };
const openedManifest = { ...authorizedManifest, assets: [openedAsset, secondOpenedAsset], mixerSets: [] };
await metadata.storeOfflineSnapshot(envelope, partition);
await metadata.rememberOpenedPiece(openedManifest);
let objectDownloads = 0;
const originalFetch = globalThis.fetch;
globalThis.fetch = async (input) => {
  if (String(input).includes("/pwa/offline-data")) return Response.json(envelope);
  if (String(input).startsWith("/api/")) {
    const asset = authorizedManifest.assets.find((item) => item.downloadUrl === String(input));
    return Response.json({ signedUrl: `https://storage.invalid${String(input)}`, remoteFingerprint: asset.remoteFingerprint });
  }
  objectDownloads += 1;
  return new Response(plaintext);
};
const openedOptions = {
  initialUrl: "https://storage.invalid/opened",
  createObjectUrl: () => "blob:opened",
  revokeObjectUrl: () => {},
};
const firstOpen = await assetResolver.resolvePracticeAsset(openedAsset, openedOptions);
assert.equal(firstOpen.source, "local");
firstOpen.release();
await database.withOfflineTransaction([offlineTypes.offlineStoreNames.assetManifest], "readwrite", async (tx) => {
  const store = tx.objectStore(offlineTypes.offlineStoreNames.assetManifest);
  const entry = await database.idbRequest(store.get(offlineTypes.offlineManifestKey(openedAsset)));
  await database.idbRequest(store.put({ ...entry, lastAccessedAt: "2020-01-01T00:00:00.000Z" }));
});
const secondOpen = await assetResolver.resolvePracticeAsset(openedAsset, openedOptions);
assert.equal(secondOpen.source, "local");
assert.equal(objectDownloads, 1, "reopening does not fetch the Storage object");
assert.ok(Date.parse((await rawOfflineRecords()).manifests[0].lastAccessedAt) > Date.parse("2020-01-01T00:00:00.000Z"));
const concurrent = await Promise.all([
  assetResolver.resolvePracticeAsset(secondOpenedAsset, openedOptions),
  assetResolver.resolvePracticeAsset(secondOpenedAsset, openedOptions),
]);
concurrent.forEach((resolved) => resolved.release());
assert.equal(objectDownloads, 2, "simultaneous opens share one object download");
const [partial] = await renderablePackages.renderableOfflinePiecePackages(await metadata.listOfflinePackages(userA), userA);
assert.deepEqual(partial.manifest.assets.map((asset) => asset.assetId), [openedAsset.assetId, secondOpenedAsset.assetId]);
const encryptedOpened = (await rawOfflineRecords()).assets[0];
assert.notDeepEqual(new Uint8Array(await encryptedOpened.ciphertext.arrayBuffer()), new Uint8Array(plaintext));

const refreshedAsset = { ...openedAsset, remoteFingerprint: "opened-v2" };
await metadata.rememberOpenedPiece({ ...openedManifest, assets: [refreshedAsset, secondOpenedAsset] });
assert.equal(await assetStore.isOfflineAssetReady(refreshedAsset), false);
const refreshed = await assetResolver.resolvePracticeAsset(refreshedAsset, openedOptions);
refreshed.release();
assert.equal(objectDownloads, 3, "changed fingerprint downloads once");
assert.equal(await assetStore.isOfflineAssetReady(openedAsset), false);
assert.equal((await rawOfflineRecords()).assets.length, 2, "old encrypted revision is removed");
const [refreshedPartial] = await renderablePackages.renderableOfflinePiecePackages(await metadata.listOfflinePackages(userA), userA);
assert.deepEqual(refreshedPartial.manifest.assets.map((asset) => asset.remoteFingerprint), ["opened-v2", secondOpenedAsset.remoteFingerprint]);

await metadata.rememberOpenedPiece(authorizedManifest);
await assetResolver.cacheOpenedMixerGroup(authorizedManifest.mixerSets[0], authorizedManifest.assets);
assert.equal(objectDownloads, 4, "the complete mixer group reuses the unchanged track");
await assetResolver.cacheOpenedMixerGroup(authorizedManifest.mixerSets[0], authorizedManifest.assets);
assert.equal(objectDownloads, 4, "ready mixer group is reused");
const [offlineMixer] = await renderablePackages.renderableOfflinePiecePackages(await metadata.listOfflinePackages(userA), userA);
assert.equal(offlineMixer.manifest.mixerSets.length, 1);

globalThis.fetch = originalFetch;

await database.clearOfflineDatabaseContents();
await metadata.storeOfflineSnapshot(envelope, partition);
const cleanupNow = Date.parse("2026-10-01T12:00:00.000Z");
const day = 24 * 60 * 60 * 1000;
const aged = (days) => new Date(cleanupNow - days * day).toISOString();
const cleanupPieces = [pieceA,
  "50000000-0000-4000-8000-000000000002",
  "50000000-0000-4000-8000-000000000003",
  "50000000-0000-4000-8000-000000000004"];
const cleanupDescriptors = cleanupPieces.map((pieceId, index) => ({
  ...openedAsset, pieceId,
  assetId: `60000000-0000-4000-8000-${String(index + 21).padStart(12, "0")}`,
  remoteFingerprint: `cleanup-${index}`,
}));
for (const [index, asset] of cleanupDescriptors.entries()) {
  const key = offlineTypes.offlinePackageKey(asset);
  await assetStore.storeEncryptedOfflineAsset({ descriptor: asset, packageKeys: [key], plaintext });
  await metadata.storeOfflinePackage({
    ...partial,
    packageKey: key,
    pieceId: asset.pieceId,
    pieceTitle: `Cleanup ${index}`,
    manifest: { ...openedManifest, assets: [asset], piece: { ...openedManifest.piece, id: asset.pieceId } },
    sources: index === 1 ? ["manual"] : ["automatic"],
    inactiveSince: index === 0 ? null : aged(31),
    updatedAt: aged(31),
  });
}
const oldSibling = { ...cleanupDescriptors[3], assetId: "60000000-0000-4000-8000-000000000025" };
await assetStore.storeEncryptedOfflineAsset({
  descriptor: oldSibling,
  packageKeys: [offlineTypes.offlinePackageKey(oldSibling)],
  plaintext,
});
const siblingPackage = await metadata.readOfflinePackage(offlineTypes.offlinePackageKey(oldSibling));
await metadata.storeOfflinePackage({
  ...siblingPackage,
  manifest: { ...siblingPackage.manifest, assets: [...siblingPackage.manifest.assets, oldSibling] },
});
await database.withOfflineTransaction([offlineTypes.offlineStoreNames.assetManifest], "readwrite", async (tx) => {
  const store = tx.objectStore(offlineTypes.offlineStoreNames.assetManifest);
  for (const entry of await database.idbRequest(store.getAll())) {
    await database.idbRequest(store.put({ ...entry,
      downloadedAt: aged(31), lastAccessedAt: entry.pieceId === cleanupPieces[3] && entry.assetId !== oldSibling.assetId
        ? aged(29.1) : aged(31),
    }));
  }
});
const stagedStoreName = offlineTypes.offlineStoreNames.stagedAssets;
const stagedRows = await Promise.all([2, 0, 2].map(async (age, index) => {
  const stage = await assetStore.stageEncryptedOfflineAsset({
    descriptor: cleanupDescriptors[0], packageKeys: [packageKey], plaintext,
  });
  const row = { ...stage, createdAt: aged(age), membershipId: index === 2 ? membershipB : membershipA };
  await database.withOfflineTransaction([stagedStoreName], "readwrite", async (tx) => {
    await database.idbRequest(tx.objectStore(stagedStoreName).put(row));
  });
  return row;
}));
await pieceCacheCleanup.cleanupLocalPieceCache(activeEnvelope, cleanupNow);
const remainingStages = await database.withOfflineTransaction([stagedStoreName], "readonly",
  (tx) => database.idbRequest(tx.objectStore(stagedStoreName).getAllKeys()));
const remainingBlobs = (await rawOfflineRecords()).assets.map((asset) => asset.localStorageKey);
for (const [index, stage] of stagedRows.entries()) {
  assert.equal(remainingStages.includes(stage.stagingKey), index !== 0);
  assert.equal(remainingBlobs.includes(stage.localStorageKey), index !== 0);
}
assert.equal(await assetStore.isOfflineAssetReady(cleanupDescriptors[0]), true, "active pin survives");
assert.equal(await assetStore.isOfflineAssetReady(cleanupDescriptors[1]), true, "manual pin survives");
assert.equal(await assetStore.isOfflineAssetReady(cleanupDescriptors[2]), false, "expired inactive copy is deleted");
assert.equal(await assetStore.isOfflineAssetReady(cleanupDescriptors[3]), true, "recent inactive copy survives");
assert.equal(await assetStore.isOfflineAssetReady(oldSibling), false, "an older file expires while its sibling remains recent");
assert.ok(await metadata.readOfflinePackage(offlineTypes.offlinePackageKey(oldSibling)));
await pieceCacheCleanup.cleanupLocalPieceCache(activeEnvelope, cleanupNow + 23 * 60 * 60 * 1000);
assert.equal(await assetStore.isOfflineAssetReady(cleanupDescriptors[3]), true, "cleanup is throttled");
await pieceCacheCleanup.cleanupLocalPieceCache(activeEnvelope, cleanupNow + 25 * 60 * 60 * 1000);
assert.equal(await assetStore.isOfflineAssetReady(cleanupDescriptors[3]), false, "expired copy is removed on next eligible cleanup");
assert.equal(await assetStore.isOfflineAssetReady(cleanupDescriptors[0]), true);
assert.equal(await assetStore.isOfflineAssetReady(cleanupDescriptors[1]), true);
const retainedUrl = packageApiUrl.replace(pieceA, cleanupPieces[1]);
assert.deepEqual(await syncManager.syncAutomaticOfflinePieces(activeEnvelope, (input, init) =>
  input === retainedUrl ? new Response(null, { status: 503 }) : automaticFetcher(input, init)),
  { failedPieces: 1, syncedPieces: 1, totalPieces: 2 }, "count failed pins alongside successful Learning pieces");
// Isolate the cleanup failure below from a second, unrelated pin request.
await syncManager.removeOfflinePieceSource(offlineTypes.offlinePackageKey(cleanupDescriptors[1]), "manual");
await database.withOfflineTransaction([offlineTypes.offlineStoreNames.packages], "readwrite", async (tx) => {
  await database.idbRequest(tx.objectStore(offlineTypes.offlineStoreNames.packages).put({
    ...partial,
    packageKey: `${packageKey}:broken-local-record`,
    pieceId: "50000000-0000-4000-8000-000000000099",
    sources: undefined,
  }));
});
assert.deepEqual(await syncManager.syncAutomaticOfflinePieces(activeEnvelope, automaticFetcher), {
  failedPieces: 0, syncedPieces: 1, totalPieces: 1,
}, "a cleanup failure does not break startup sync");
console.log("PASS local piece policy: encrypted recent files, reuse, freshness, active/manual retention and daily expiry");
await assert.rejects(assetStore.stageEncryptedOfflineAsset({
  descriptor: { ...openedAsset, assetType: "musicxml", expectedSize: null },
  packageKeys: [packageKey], plaintext: new ArrayBuffer(2 * 1024 * 1024 + 1),
}), /musicxml_resource_limit/u);


// Confirm the prior HIGH fix against real encrypted IndexedDB records.
const reconciliation = await importBundled("lib/offline/entitlement-reconciliation.ts");
const authorization = await importBundled("lib/offline/authorization.ts");
await database.clearOfflineDatabaseContents();
await metadata.storeOfflineSnapshot(envelope, partition);
currentAutomaticManifest = authorizedManifest;
await syncManager.syncOfflinePiecePackage({ manifest: authorizedManifest, source: "manual", fetcher: automaticFetcher });
const newerEnvelope = { ...envelope, authority: {
  validatedAt: new Date(Date.now() + 1000).toISOString(),
  expiresAt: new Date(Date.now() + 60000).toISOString(),
} };
newerEnvelope.generatedAt = newerEnvelope.authority.validatedAt;
const oldRecord = await metadata.readOfflinePackage(packageKey);
await metadata.storeOfflineSnapshot(newerEnvelope, partition);
assert.deepEqual(await renderablePackages.renderableOfflinePiecePackages([oldRecord], userA), [],
  "a newer partition grant cannot revive an unreconciled retained package");
await reconciliation.reconcileOfflinePackageEntitlements(newerEnvelope, automaticFetcher);
const revalidated = await metadata.readOfflinePackage(packageKey);
assert.equal(revalidated.authorizationValidatedAt, newerEnvelope.authority.validatedAt);
assert.equal((await renderablePackages.renderableOfflinePiecePackages([revalidated], userA)).length, 1);
currentAutomaticManifest = { ...authorizedManifest, entitlementFingerprint: `sha256:${"b".repeat(64)}` };
await reconciliation.reconcileOfflinePackageEntitlements(newerEnvelope, automaticFetcher);
assert.equal(await metadata.readOfflinePackage(packageKey), null);
assert.equal((await rawOfflineRecords()).assets.length, 0,
  "changed file/audience entitlement purges retained ciphertext even outside the active snapshot");
currentAutomaticManifest = authorizedManifest;
for (const status of [400, 401, 403, 404, 409, 410]) {
  await syncManager.syncOfflinePiecePackage({ manifest: authorizedManifest, source: "manual", fetcher: automaticFetcher });
  await reconciliation.reconcileOfflinePackageEntitlements(newerEnvelope, async () => new Response(null, { status }));
  assert.equal(await metadata.readOfflinePackage(packageKey), null);
  assert.equal((await rawOfflineRecords()).assets.length, 0);
}
await syncManager.syncOfflinePiecePackage({ manifest: authorizedManifest, source: "manual", fetcher: automaticFetcher });
const latestEnvelope = { ...newerEnvelope, authority: { ...newerEnvelope.authority,
  validatedAt: new Date(Date.now() + 2000).toISOString() } };
latestEnvelope.generatedAt = latestEnvelope.authority.validatedAt;
await assert.rejects(refreshAndSync(partition, async (input) =>
  String(input) === pwa.buildOfflineDataUrl(partition) ? Response.json(latestEnvelope) : new Response(null, { status: 503 })),
  /offline_package_entitlement_unreachable/u);
assert.equal((await authorization.readOfflineAuthorization(partition)).grant.lastOnlineVerifiedAt,
  newerEnvelope.authority.validatedAt, "an unreachable retained-package check must not renew the partition lease");
assert.ok(await metadata.readOfflinePackage(packageKey), "transient errors preserve bytes without extending authority");
console.log("PASS prior HIGH fix: retained package reconciliation, ciphertext purge, lease stamps and fail-closed renewal");

// Exercise the production ordering: reconcile first, renew the grant, then
// synchronize. The saved package starts with the legacy whole-package proof.
await database.clearOfflineDatabaseContents();
await metadata.storeOfflineSnapshot(envelope, partition);
await syncManager.syncOfflinePiecePackage({ manifest: authorizedManifest, source: "manual", fetcher: automaticFetcher });
const cachedById = async () => new Map((await rawOfflineRecords()).manifests.map((asset) => [asset.assetId, asset]));
const beforeMetadataEdit = await cachedById();
const usage = await importBundled("lib/offline/cleanup.ts");
const storageBefore = await usage.calculateOfflineAssetUsage(userA, partition);
assert.ok(storageBefore > 0);
assert.equal(await usage.calculateOfflineAssetUsage(userA, { ...partition, membershipId: "other" }), 0);
const firstFile = [...beforeMetadataEdit.values()][0];
const duplicateKey = firstFile.manifestKey + ":shared";
await database.withOfflineTransaction([offlineTypes.offlineStoreNames.assetManifest], "readwrite", async tx => {
  await database.idbRequest(tx.objectStore(offlineTypes.offlineStoreNames.assetManifest).put({ ...firstFile, manifestKey: duplicateKey }));
});
assert.equal(await usage.calculateOfflineAssetUsage(userA, partition), storageBefore);
await database.withOfflineTransaction([offlineTypes.offlineStoreNames.assetManifest], "readwrite", async tx => {
  await database.idbRequest(tx.objectStore(offlineTypes.offlineStoreNames.assetManifest).delete(duplicateKey));
});
const withAuthorizedRevisions = (manifest, extraAssets = []) => ({
  ...manifest,
  authorizedAssetRevisions: Object.fromEntries(
    [...manifest.assets, ...extraAssets].map(({ assetId, remoteFingerprint }) => [assetId, remoteFingerprint]),
  ),
});
const extraAssetId = "60000000-0000-4000-8000-000000000094";
const extraAsset = { ...authorizedManifest.assets[0], assetId: extraAssetId, logicalGroupId: null,
  downloadUrl: `${assetApiPrefix}${extraAssetId}` };
const extraCiphertext = await assetStore.storeEncryptedOfflineAsset({
  descriptor: extraAsset, packageKeys: [packageKey], plaintext,
});
currentAutomaticManifest = withAuthorizedRevisions({
  ...authorizedManifest,
  entitlementFingerprint: `sha256:${"b".repeat(64)}`,
  piece: { ...authorizedManifest.piece, title: "Renamed piece", practiceNote: "New rehearsal note" },
  assets: authorizedManifest.assets.map((asset) => ({ ...asset, title: "Renamed file" })),
}, [extraAsset]);
const beforeMetadataDownloads = automaticObjectDownloads;
await refreshAndSync(partition, onDemandFetcher);
assert.equal(automaticObjectDownloads, beforeMetadataDownloads, "metadata-only edits download zero files");
assert.equal((await metadata.readOfflinePackage(packageKey)).pieceTitle, "Renamed piece");
assert.equal((await metadata.readOfflinePackage(packageKey)).manifest.piece.practiceNote, "New rehearsal note");
assert.equal((await cachedById()).get(extraAssetId).localStorageKey, extraCiphertext.localStorageKey);
for (const [id, entry] of beforeMetadataEdit) {
  assert.equal((await cachedById()).get(id).localStorageKey, entry.localStorageKey);
}

const preferences = await importBundled("lib/offline/download-preference.ts");
const [changedAsset, unchangedAsset] = currentAutomaticManifest.assets;
const replacement = { ...changedAsset, remoteFingerprint: `sha256:${"c".repeat(64)}` };
currentAutomaticManifest = withAuthorizedRevisions({
  ...currentAutomaticManifest,
  assets: [replacement, unchangedAsset],
}, [extraAsset]);
await preferences.setDownloadPreference(partition, { mode: "manual", paused: false });
await refreshAndSync(partition, onDemandFetcher);
assert.equal(automaticObjectDownloads, beforeMetadataDownloads, "manual mode waits for user action");
assert.equal(await assetStore.isOfflineAssetReady(changedAsset), false, "old revision withdrawn");
assert.equal(await assetStore.isOfflineAssetReady(replacement), false);
assert.equal(await assetStore.isOfflineAssetReady(unchangedAsset), true);
assert.equal((await metadata.readOfflinePackage(packageKey)).authorizationValidatedAt,
  (await metadata.readOfflineSnapshot(partition)).authority.validatedAt);
await preferences.setDownloadPreference(partition, { mode: "automatic", paused: false });
await refreshAndSync(partition, onDemandFetcher);
assert.equal(automaticObjectDownloads, beforeMetadataDownloads + 1, "one revised file downloads once");
assert.ok((await metadata.readOfflinePackage(packageKey)).sources.includes("manual"));
assert.equal((await cachedById()).get(unchangedAsset.assetId).localStorageKey, beforeMetadataEdit.get(unchangedAsset.assetId).localStorageKey);
assert.equal((await cachedById()).get(replacement.assetId).remoteFingerprint, replacement.remoteFingerprint);
assert.ok(!(await rawOfflineRecords()).assets.some((entry) => entry.localStorageKey === beforeMetadataEdit.get(replacement.assetId).localStorageKey));

// A caller can lose access to a previously opened optional file without a
// change to the selected package. Both active and staged copies must go.
await assetStore.stageEncryptedOfflineAsset({ descriptor: extraAsset, packageKeys: [packageKey], plaintext });
currentAutomaticManifest = withAuthorizedRevisions(currentAutomaticManifest);
await refreshAndSync(partition, onDemandFetcher);
assert.equal(automaticObjectDownloads, beforeMetadataDownloads + 1, "revoking an optional file downloads nothing");
assert.equal(await assetStore.isOfflineAssetReady(extraAsset), false);
assert.equal((await rawOfflineRecords()).assets.length, 2, "revoked active and staged ciphertext were purged");
assert.equal(isOfflinePiecePackageManifest({ ...currentAutomaticManifest, authorizedAssetRevisions: {} }), false);
console.log("PASS fresh asset authorization: legacy cache reuse, metadata-only edits, exact revision refresh and scoped ciphertext revocation");

await database.clearOfflineDatabaseContents();
assert.equal(await preferences.automaticDownloadsAllowed(partition), true);
await preferences.setDownloadPreference(partition, { mode: "manual", paused: false });
for (const key of ["membershipId", "organizationId", "userId"]) {
  assert.equal(await preferences.automaticDownloadsAllowed({ ...partition, [key]: "other" }), true);
}
await database.clearOfflineDatabaseContents({ preserveDeviceSettings: true });
const reopened = await importBundled("lib/offline/download-preference.ts");
assert.equal(await reopened.automaticDownloadsAllowed(partition), false);
await database.clearOfflineDatabaseContents();
const legacySettings = await metadata.readOfflineDeviceSettings(userA);
await database.withOfflineTransaction(["settings"], "readwrite", async (tx) => {
  await database.idbRequest(tx.objectStore("settings").put({
    ...legacySettings, keepActivePiecesOffline: false, lastAppliedAutomaticStorageEnforcementVersion: 1,
  }));
});
currentAutomaticManifest = authorizedManifest;
const activeAndArchivedEnvelope = {
  ...activeEnvelope,
  data: { ...activeEnvelope.data, pieces: [
    ...activeEnvelope.data.pieces,
    { ...activeEnvelope.data.pieces[0], id: "50000000-0000-4000-8000-000000000099", status: "archived" },
  ] },
};
const startupFetcher = async (input, init) =>
  String(input) === offlineDataUrl ? Response.json(activeAndArchivedEnvelope) : automaticFetcher(input, init);
const beforeStartupDownloads = automaticObjectDownloads;
assert.equal(await preferences.automaticDownloadsAllowed(partition), false);
assert.equal((await refreshAndSync(partition, startupFetcher)).totalPieces, 0);
assert.equal(automaticObjectDownloads, beforeStartupDownloads);
assert.deepEqual(await metadata.readOfflineSnapshot(partition), activeAndArchivedEnvelope);
Object.defineProperty(navigator, "connection", { configurable: true, value: { saveData: true } });
assert.equal(await preferences.dataSaver(), true);
delete navigator.connection;
await preferences.setDownloadPreference(partition, { mode: "automatic", paused: true });
assert.equal((await refreshAndSync(partition, startupFetcher)).totalPieces, 0);
await preferences.setDownloadPreference(partition, { mode: "automatic", paused: false });
assert.deepEqual(await refreshAndSync(partition, startupFetcher),
  { failedPieces: 0, syncedPieces: 1, totalPieces: 1 });
assert.equal(automaticObjectDownloads, beforeStartupDownloads + authorizedManifest.assets.length);
assert.deepEqual((await metadata.listOfflinePackages(userA)).map(({ pieceId }) => pieceId), [pieceA]);
await refreshAndSync(partition, startupFetcher);
assert.equal(automaticObjectDownloads, beforeStartupDownloads + authorizedManifest.assets.length,
  "legacy opt-outs reuse the same bytes after their first sync");
console.log("PASS automatic storage: legacy opt-out respected until explicitly enabled, active Pieces only and unchanged bytes reused");

await preferences.setDownloadPreference(partition, { mode: "manual", paused: false });
await refreshAndSync(partition, startupFetcher);
assert.equal((await metadata.readOfflinePackage(packageKey)).status, "ready");
assert.equal(automaticObjectDownloads, beforeStartupDownloads + authorizedManifest.assets.length);
assert.equal(await preferences.automaticDownloadsAllowed({ ...partition, userId: userB }), true);
await preferences.setDownloadPreference(partition, { mode: "automatic", paused: false });
let denialRequests = 0;
assert.deepEqual(await refreshAndSync(partition, async (input) => {
  if (String(input) === offlineDataUrl) return Response.json(activeEnvelope);
  assert.equal(String(input), packageApiUrl);
  denialRequests += 1;
  return new Response(null, { status: 403 });
}), { failedPieces: 1, syncedPieces: 0, totalPieces: 1 });
assert.equal(denialRequests, 1, "a denied package is not requested twice within a pass");
assert.equal(await metadata.readOfflinePackage(packageKey), null);

const intercepted = [];
await refreshAndSync(partition, async (input, init) => {
  if (String(input).startsWith("https://storage.invalid/api/")) {
    intercepted.push(input);
    await preferences.setDownloadPreference(partition, { mode: "manual", paused: false });
  }
  return startupFetcher(input, init);
});
assert.equal(intercepted.length, 1, "stop before fetching another asset");
assert.equal((await metadata.readOfflinePackage(packageKey)).status, "incomplete");
await preferences.setDownloadPreference(partition, { mode: "automatic", paused: false });
await syncManager.removeOfflinePiecePackage(packageKey);
const retryRequests = [];
let failSecond = true;
const retryFetcher = async (input, init) => {
  if (String(input).startsWith("https://storage.invalid/api/")) {
    const index = authorizedManifest.assets.findIndex(asset => String(input).endsWith(asset.assetId));
    retryRequests.push(index);
    if (failSecond && index === 1) return new Response(null, { status: 503 });
  }
  return startupFetcher(input, init);
};
async function expireRetry(expectedMinutes) {
  const record = await metadata.readOfflinePackage(packageKey);
  assert.equal(record.downloadRetry.delayMs, expectedMinutes * 60_000);
  await metadata.storeOfflinePackage({ ...record, downloadRetry: {
    ...record.downloadRetry, failedAt: Date.now() - record.downloadRetry.delayMs,
  } });
}
for (const delay of [2, 4, 8, 16, 30, 30]) {
  retryRequests.length = 0;
  assert.equal((await refreshAndSync(partition, retryFetcher)).failedPieces, 1);
  assert.equal((await refreshAndSync(partition, retryFetcher)).syncedPieces, 0);
  assert.deepEqual(retryRequests, [0, 1], "reconciliation preserves the retry deadline");
  await expireRetry(delay);
}
failSecond = false;
assert.equal((await refreshAndSync(partition, retryFetcher)).syncedPieces, 1);
assert.equal((await metadata.readOfflinePackage(packageKey)).downloadRetry, undefined);
await syncManager.removeOfflinePiecePackage(packageKey);
failSecond = true;
await refreshAndSync(partition, retryFetcher);
currentAutomaticManifest = { ...authorizedManifest, assets: authorizedManifest.assets.map((asset) =>
  ({ ...asset, remoteFingerprint: `sha256:${"f".repeat(64)}` })) };
failSecond = false;
assert.equal((await refreshAndSync(partition, retryFetcher)).syncedPieces, 1, "new revisions bypass the delay");
console.log("PASS automatic download backoff, recovery and revision changes");

// Page the association projection, including the former 60-piece boundary.
const { collectLearningPieces } = await importBundled("lib/offline/automatic-selection.ts");
const link = index => ({
  id: String(index).padStart(6, "0"), ensemble_id: ensembleA,
  pieces: { ...activeEnvelope.data.pieces[0], id: String(index) },
});
for (const size of [0, 1, 59, 60, 61, 100, 201]) {
  const links = Array.from({ length: size }, (_, i) => link(i + 1));
  const result = await collectLearningPieces(async (after, limit) => {
    const rest = links.filter(row => !after || row.id > after);
    return { count: rest.length, data: rest.slice(0, limit), error: null };
  });
  assert.equal(result.length, size);
  assert.equal(new Set(result.map(piece => piece.id)).size, size);
}
const shared = [link(1), { ...link(1), id: "000002" }, { ...link(1), id: "000003", ensemble_id: "second" }];
const selection = await collectLearningPieces(async () => ({ data: shared, count: 3, error: null }));
assert.deepEqual(selection[0].ensemble_pieces.map(row => row.ensemble_id), [ensembleA, "second"]);
const beforeInterrupted = await metadata.readOfflinePackage(packageKey);
for (const interrupted of [
  { data: [], count: 1 }, { data: [], count: 0 }, { data: null, error: new Error("offline") },
  { data: [link(1)], count: 1 }, { data: [{ ...link(101), pieces: { status: "ready" } }], count: 1 },
]) {
  await assert.rejects(collectLearningPieces(async (after, limit) => after ? interrupted : {
    data: Array.from({ length: limit }, (_, i) => link(i + 1)), count: 101,
  }));
}
assert.deepEqual(await metadata.readOfflinePackage(packageKey), beforeInterrupted);
const duplicateEnvelope = { ...activeEnvelope, data: { ...activeEnvelope.data,
  pieces: [...activeEnvelope.data.pieces, { ...activeEnvelope.data.pieces[0], ensembleIds: [ensembleA, ensembleA] }] } };
let checks = 0;
const changed = await syncManager.syncAutomaticOfflinePieces(duplicateEnvelope, async () => {
  checks++;
  return Response.json({ ...authorizedManifest, piece: { ...authorizedManifest.piece, status: "ready" } });
});
assert.deepEqual(changed, { totalPieces: 1, syncedPieces: 0, failedPieces: 1 });
assert.equal(checks, 1);
const many = { ...activeEnvelope, data: { ...activeEnvelope.data, pieces: Array.from({ length: 100 }, (_, i) => ({
  ...activeEnvelope.data.pieces[0], id: i === 0 ? pieceA : `50000000-0000-4000-8000-${String(i+1).padStart(12, "0")}`,
})) } };
for (const name of ["QuotaExceededError", "AbortError"]) {
  checks = 0;
  const partialResult = await syncManager.syncAutomaticOfflinePieces(many, async () => {
    checks++;
    throw new DOMException("interrupted", name);
  });
  assert.deepEqual(partialResult, { totalPieces: 100, syncedPieces: 0, failedPieces: 100 });
  assert.equal(checks, 1);
  assert.equal((await metadata.readOfflinePackage(packageKey)).status, "ready");
}
// Exercise two complete passes, including staging, encryption, reuse and the
// last piece beyond both the old cutoff and a single typical choir.
let transfers = 0;
const fetchMany = async (url, init) => {
  if (url.startsWith("https://storage.invalid/")) {
    transfers++;
    return new Response(plaintext, { headers: { "content-length": String(plaintext.byteLength) } });
  }
  const id = url.split("/pieces/")[1].split("/")[0];
  const prefix = assetApiPrefix.replace(pieceA, id);
  const assetId = id.replace(/^./u, "7");
  const asset = {
    ...authorizedManifest.assets[0], pieceId: id, assetId, logicalGroupId: null,
    downloadUrl: prefix + assetId,
  };
  if (url.endsWith("/offline-package")) return Response.json({
    ...authorizedManifest, assets: [asset], mixerSets: [], generatedAt: new Date().toISOString(),
    piece: { ...authorizedManifest.piece, id },
  });
  const signedUrl = "https://storage.invalid" + asset.downloadUrl;
  if (url.endsWith("/batch")) return Response.json({
    assets: JSON.parse(init.body).assets.map(item => ({ ...item, signedUrl })),
  });
  return Response.json({ signedUrl, remoteFingerprint: asset.remoteFingerprint });
};
for (let pass = 1; pass <= 2; pass++) {
  assert.deepEqual(await syncManager.syncAutomaticOfflinePieces(many, fetchMany),
    { totalPieces: 100, syncedPieces: 100, failedPieces: 0 });
  assert.equal(transfers, 100, "unchanged assets must not transfer again");
}
console.log("PASS paginated Learning selection, deduplication, interruption, storage and status changes");

const sourceFiles = [
  "lib/offline/asset-store.ts",
  "lib/offline/crypto.ts",
  "lib/offline/keys.ts",
  "lib/pwa-cleanup.ts",
];
const source = await Promise.all(
  sourceFiles.map(async (file) => [file, await readText(file)]),
);
assert.doesNotMatch(source.map(([, text]) => text).join("\n"), /AES[_-]?KEY\s*=|hard.?coded.?key/iu);
assert.match(source.find(([file]) => file.endsWith("crypto.ts"))[1], /AES-GCM/u);
assert.match(source.find(([file]) => file.endsWith("keys.ts"))[1], /extractable/u);
assert.match(source.find(([file]) => file.endsWith("pwa-cleanup.ts"))[1], /clearOfflineDatabaseContents/u);
assert.match(
  await readText("app/sw.ts"),
  /isExplicitlyNetworkOnlyRequest/u,
);
assert.doesNotMatch(
  await readText("app/sw.ts"),
  /handleOfflineDataRequest/u,
);
const warmupSource = await readText("components/OfflineDataWarmup.tsx");
assert.match(warmupSource, /usePathname/u);
assert.match(warmupSource, /useSearchParams/u);
assert.match(warmupSource, /addEventListener\("focus", requestWarmUpFromLifecycle\)/u);
assert.match(warmupSource, /addEventListener\("pageshow", requestWarmUpFromLifecycle\)/u);
assert.match(warmupSource, /addEventListener\("visibilitychange", warmUpWhenVisible\)/u);
assert.match(warmupSource, /rerunRequested/u);
assert.match(warmupSource, /reportUnavailable[\s\S]*?announceAutomaticOfflineSyncProgress[\s\S]*?status: "error"/u);
assert.match(warmupSource, /automaticWarmUpMinimumIntervalMs = 60_000/u);
const organizationShellSource = await readText("components/organization/OrganizationScopedShell.tsx");
assert.match(organizationShellSource, /<Suspense fallback=\{null\}>/u);
const overviewSource = await readText("components/offline/OfflineOverview.tsx");
const pieceControlSource = await readText("components/offline/OfflinePieceControl.tsx");
const storageManagerSource = await readText("components/offline/OfflineStorageManager.tsx");
assert.match(overviewSource, /removeOfflinePiecePackage/u);
assert.match(pieceControlSource, /removeOfflinePieceSource\(packageKey, "manual"\)/u);
assert.doesNotMatch(storageManagerSource, /removeOfflinePieceSource/u);

console.log("Offline Mode checks passed.");

function descriptor({ assetId, fingerprint, groupId = null }) {
  return {
    assetId,
    assetType: "audio",
    ensembleId: ensembleA,
    expectedSize: plaintext.byteLength,
    logicalGroupId: groupId,
    membershipId: membershipA,
    mimeType: "audio/mpeg",
    organizationId: organizationA,
    pieceId: pieceA,
    remoteFingerprint: fingerprint,
    userId: userA,
  };
}

async function rawOfflineRecords() {
  const db = await database.openOfflineDatabase();
  const transaction = db.transaction(
    [offlineTypes.offlineStoreNames.assetManifest, offlineTypes.offlineStoreNames.assets],
    "readonly",
  );
  const manifests = await request(
    transaction.objectStore(offlineTypes.offlineStoreNames.assetManifest).getAll(),
  );
  const assets = await request(
    transaction.objectStore(offlineTypes.offlineStoreNames.assets).getAll(),
  );
  return { assets, manifests };
}

async function deleteRawOfflineAsset(localStorageKey) {
  const db = await database.openOfflineDatabase();
  const transaction = db.transaction([offlineTypes.offlineStoreNames.assets], "readwrite");
  await request(
    transaction.objectStore(offlineTypes.offlineStoreNames.assets).delete(localStorageKey),
  );
}

function request(idbRequest) {
  return new Promise((resolve, reject) => {
    idbRequest.onsuccess = () => resolve(idbRequest.result);
    idbRequest.onerror = () => reject(idbRequest.error);
  });
}

async function readText(file) {
  const { readFile } = await import("node:fs/promises");
  return readFile(file, "utf8");
}

async function importBundled(entryPoint) {
  const result = await build({
    absWorkingDir: process.cwd(),
    bundle: true,
    entryPoints: [entryPoint],
    format: "esm",
    platform: "node",
    target: "node22",
    write: false,
  });
  return import(
    `data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString("base64")}`
  );
}

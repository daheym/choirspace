"use client";

import { isOfflineAssetReady, listOfflineAssetManifest } from "@/lib/offline/asset-store";
import { readOfflineAuthorization } from "@/lib/offline/authorization";
import { offlineManifestKey, type OfflinePiecePackageRecord } from "@/lib/offline/types";

// A recently opened piece may have only the files the member actually used.
// Render those files through the existing offline piece view, never an
// incomplete mixer set or a file with a mismatched remote fingerprint.
export async function renderableOfflinePiecePackages(records: readonly OfflinePiecePackageRecord[], userId: string) {
  const authorizedRecords = (await Promise.all(records.map(async (record) => {
    if (!record.authorizationValidatedAt) return null;
    const authorization = await readOfflineAuthorization(record);
    return authorization.status === "valid" &&
        authorization.grant.lastOnlineVerifiedAt === record.authorizationValidatedAt
      ? record
      : null;
  }))).filter((record): record is OfflinePiecePackageRecord => record !== null);
  const entries = await listOfflineAssetManifest(userId);
  const byKey = new Map(entries.map((entry) => [entry.manifestKey, entry]));
  const rendered = await Promise.all(authorizedRecords.map(async (record) => {
    const readiness = await Promise.all(record.manifest.assets.map(isOfflineAssetReady));
    const readyIds = new Set(record.manifest.assets
      .filter((_, index) => readiness[index])
      .map((asset) => asset.assetId));
    const mixerSets = record.manifest.mixerSets.filter((set) =>
      set.assetIds.every((id) => readyIds.has(id)));
    const incompleteMixerIds = new Set(record.manifest.mixerSets
      .filter((set) => !mixerSets.includes(set)).flatMap((set) => set.assetIds));
    const assets = record.manifest.assets.filter((asset) =>
      readyIds.has(asset.assetId) && !incompleteMixerIds.has(asset.assetId));
    if (assets.length === 0 && record.manifest.assets.length > 0) return null;
    if (assets.length === 0 && record.status !== "ready") return null;
    const selectedIds = new Set(assets.map((asset) => asset.assetId));
    return {
      ...record,
      manifest: {
        ...record.manifest,
        assets,
        measureMaps: record.manifest.measureMaps.filter((map) => selectedIds.has(map.audioAssetId)),
        mixerSets,
      },
      size: assets.reduce((size, asset) => size + (byKey.get(offlineManifestKey(asset))?.size ?? 0), 0),
      status: "ready" as const,
    };
  }));
  return rendered.filter((record): record is NonNullable<typeof record> => record !== null);
}

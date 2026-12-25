"use client";

import { idbRequest, withOfflineTransaction } from "@/lib/offline/database";
import { withPieceCacheScopeLock } from "@/lib/offline/download-lock";
import { offlinePackageKey, offlineScopeKey, offlineStoreNames, type OfflineAssetManifestEntry, type OfflineConcertPackageRecord, type OfflineDeviceSettings, type OfflinePiecePackageRecord, type OfflineStagedAssetEntry } from "@/lib/offline/types";
import type { OfflineSnapshotEnvelope } from "@/lib/pwa";

export const localPieceCacheRetentionMs = 30 * 24 * 60 * 60 * 1000;
export const localPieceCacheCleanupIntervalMs = 24 * 60 * 60 * 1000;

export function isRecentLocalPieceFile(accessedAt: string | undefined, now: number) {
  const timestamp = accessedAt ? Date.parse(accessedAt) : NaN;
  // Invalid legacy metadata is not grounds for deleting an encrypted file.
  return !Number.isFinite(timestamp) || now - timestamp < localPieceCacheRetentionMs;
}

export async function cleanupLocalPieceCache(envelope: OfflineSnapshotEnvelope, now = Date.now()) {
  return withPieceCacheScopeLock(offlineScopeKey({ ...envelope.partition, organizationId: envelope.organizationId }),
    () => cleanupLocalPieceCacheUnlocked(envelope, now));
}

async function cleanupLocalPieceCacheUnlocked(envelope: OfflineSnapshotEnvelope, now: number) {
  const { userId, membershipId } = envelope.partition;
  const organizationId = envelope.organizationId;
  const scopeKey = `user:${userId}`;
  const cleanupScope = `${organizationId}:${membershipId}`;
  await withOfflineTransaction(
    [offlineStoreNames.settings, offlineStoreNames.packages, offlineStoreNames.assetManifest,
      offlineStoreNames.assets, offlineStoreNames.stagedAssets],
    "readwrite",
    async (transaction) => {
      const settingsStore = transaction.objectStore(offlineStoreNames.settings);
      const settings = await idbRequest(settingsStore.get(scopeKey)) as OfflineDeviceSettings | undefined;
      const lastCleanup = settings?.lastLocalPieceCacheCleanup?.[cleanupScope]
        ? Date.parse(settings.lastLocalPieceCacheCleanup[cleanupScope]) : NaN;
      if (Number.isFinite(lastCleanup) && now >= lastCleanup &&
        now - lastCleanup < localPieceCacheCleanupIntervalMs) return;

      const packageStore = transaction.objectStore(offlineStoreNames.packages);
      const manifestStore = transaction.objectStore(offlineStoreNames.assetManifest);
      const assetStore = transaction.objectStore(offlineStoreNames.assets);
      const packages = await idbRequest(packageStore.getAll()) as (OfflinePiecePackageRecord | OfflineConcertPackageRecord)[];
      const manifests = await idbRequest(manifestStore.getAll()) as OfflineAssetManifestEntry[];
      const activeKeys = new Set(envelope.data.pieces
        .filter((piece) => piece.status === "in_progress")
        .flatMap((piece) => piece.ensembleIds.map((ensembleId) => offlinePackageKey({
          ensembleId, membershipId, organizationId, pieceId: piece.id, userId,
        }))));
      const inScope = (value: { userId: string; membershipId: string; organizationId: string }) =>
        value.userId === userId && value.membershipId === membershipId && value.organizationId === organizationId;
      const expiredPackages = new Set<string>();
      const protectedPackages = new Set<string>();
      for (const record of packages) {
        if (!inScope(record) || "packageKind" in record) continue;
        if (record.sources.includes("manual") || activeKeys.has(record.packageKey) ||
            (record.sources.includes("automatic") && !record.inactiveSince && record.manifest.piece.status === "in_progress")) {
          protectedPackages.add(record.packageKey);
          continue;
        }
        const relevantTimes = [record.inactiveSince ?? record.updatedAt,
          ...manifests.filter((entry) => entry.packageKeys.includes(record.packageKey))
            .map((entry) => entry.lastAccessedAt ?? entry.downloadedAt)];
        if (relevantTimes.some((time) => isRecentLocalPieceFile(time, now))) continue;
        expiredPackages.add(record.packageKey);
        await idbRequest(packageStore.delete(record.packageKey));
      }

      const knownPackageKeys = new Set(packages
        .filter((record) => !expiredPackages.has(record.packageKey))
        .map((record) => record.packageKey));
      const packagesByKey = new Map(packages.map((record) => [record.packageKey, record]));

      const retainedBlobKeys = new Set<string>();
      const deletedBlobKeys = new Set<string>();
      for (const entry of manifests) {
        if (!inScope(entry)) {
          retainedBlobKeys.add(entry.localStorageKey);
          continue;
        }
        const packageKeys = entry.packageKeys.filter((key) => knownPackageKeys.has(key));
        const protectedByPackage = packageKeys.some((key) => protectedPackages.has(key) ||
          "packageKind" in (packagesByKey.get(key) ?? {}));
        const relevantTimes = [entry.lastAccessedAt ?? entry.downloadedAt,
          ...packageKeys.flatMap((key) => {
            const record = packagesByKey.get(key);
            if (!record || "packageKind" in record) return [];
            return record.inactiveSince ? [record.inactiveSince]
              : entry.lastAccessedAt ? [] : [record.updatedAt];
          })];
        if (protectedByPackage || activeKeys.has(offlinePackageKey(entry)) ||
          relevantTimes.some((time) => isRecentLocalPieceFile(time, now))) {
          retainedBlobKeys.add(entry.localStorageKey);
          if (packageKeys.length !== entry.packageKeys.length) {
            await idbRequest(manifestStore.put({ ...entry, packageKeys }));
          }
        } else {
          deletedBlobKeys.add(entry.localStorageKey);
          await idbRequest(manifestStore.delete(entry.manifestKey));
        }
      }
      // A killed tab cannot roll back its encrypted stages. Give concurrent
      // writers (including concert preparation) a full day to finish.
      const stages = transaction.objectStore(offlineStoreNames.stagedAssets);
      for (const stage of await idbRequest(stages.getAll()) as OfflineStagedAssetEntry[]) {
        if (inScope(stage) && now - Date.parse(stage.createdAt) >= localPieceCacheCleanupIntervalMs) {
          await idbRequest(stages.delete(stage.stagingKey));
          deletedBlobKeys.add(stage.localStorageKey);
        } else {
          retainedBlobKeys.add(stage.localStorageKey);
        }
      }
      for (const key of deletedBlobKeys) {
        if (!retainedBlobKeys.has(key)) await idbRequest(assetStore.delete(key));
      }
      await idbRequest(settingsStore.put({
        ...(settings ?? { scopeKey, userId, lastSyncAt: null, persistence: "unknown" }),
        lastLocalPieceCacheCleanup: {
          ...settings?.lastLocalPieceCacheCleanup,
          [cleanupScope]: new Date(now).toISOString(),
        },
      } satisfies OfflineDeviceSettings));
    },
  );
}

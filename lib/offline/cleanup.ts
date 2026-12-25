"use client";

import { withPieceCacheScopeLock } from "@/lib/offline/download-lock";
import { announceOfflineStorageChanged } from "@/lib/offline/runtime-events";
import { readDownloadPreference, setDownloadPreference } from "@/lib/offline/download-preference";
import { pauseOfflineSaving } from "@/lib/offline/storage-pause";
import { invalidateScoreSources } from "@/lib/offline/score-source-events";
import { invalidateOfflineVerifications } from "@/lib/offline/verification";

import { idbRequest, withOfflineTransaction } from "@/lib/offline/database";
import {
  offlineScopeKey,
  offlineStoreNames,
  type OfflineAssetManifestEntry,
  type OfflineEncryptedAssetRecord,
  type OfflinePiecePackageRecord,
  type OfflineStagedAssetEntry,
} from "@/lib/offline/types";
import type { OfflinePartition } from "@/lib/pwa";

export async function clearOfflineDataFromProfile(partition: OfflinePartition) {
  pauseOfflineSaving(partition);
  const preference = await readDownloadPreference(partition);
  if (preference.mode === "automatic") await setDownloadPreference(partition, { ...preference, paused: true });
  await withPieceCacheScopeLock(offlineScopeKey(partition), () => clearOfflinePartitionData(partition));
  announceOfflineStorageChanged();
}

export async function clearOfflinePartitionData(partition: OfflinePartition) {
  invalidateOfflineVerifications(partition);
  invalidateScoreSources();
  if (typeof indexedDB === "undefined") return;
  const scopeKey = offlineScopeKey(partition);
  await withOfflineTransaction(
    [
      offlineStoreNames.authorizations,
      offlineStoreNames.assetManifest,
      offlineStoreNames.assets,
      offlineStoreNames.packages,
      offlineStoreNames.snapshots,
      offlineStoreNames.stagedAssets,
    ],
    "readwrite",
    async (transaction) => {
      const manifestStore = transaction.objectStore(offlineStoreNames.assetManifest);
      const assetStore = transaction.objectStore(offlineStoreNames.assets);
      const packageStore = transaction.objectStore(offlineStoreNames.packages);
      const stagedStore = transaction.objectStore(offlineStoreNames.stagedAssets);
      const manifests = await idbRequest(manifestStore.getAll()) as
        OfflineAssetManifestEntry[];
      const stagedEntries = await idbRequest(stagedStore.getAll()) as
        OfflineStagedAssetEntry[];
      const packages = await idbRequest(packageStore.getAll()) as
        OfflinePiecePackageRecord[];
      const removedBlobKeys = new Set<string>();
      const retainedBlobKeys = new Set<string>();

      for (const manifest of manifests) {
        if (entryScopeKey(manifest) === scopeKey) {
          removedBlobKeys.add(manifest.localStorageKey);
          await idbRequest(manifestStore.delete(manifest.manifestKey));
        } else {
          retainedBlobKeys.add(manifest.localStorageKey);
        }
      }
      for (const staged of stagedEntries) {
        if (entryScopeKey(staged) === scopeKey) {
          removedBlobKeys.add(staged.localStorageKey);
          await idbRequest(stagedStore.delete(staged.stagingKey));
        } else {
          retainedBlobKeys.add(staged.localStorageKey);
        }
      }
      for (const record of packages) {
        if (entryScopeKey(record) === scopeKey) {
          await idbRequest(packageStore.delete(record.packageKey));
        }
      }
      for (const localStorageKey of removedBlobKeys) {
        if (!retainedBlobKeys.has(localStorageKey)) {
          await idbRequest(assetStore.delete(localStorageKey));
        }
      }
      await idbRequest(
        transaction.objectStore(offlineStoreNames.snapshots).delete(scopeKey),
      );
      await idbRequest(
        transaction.objectStore(offlineStoreNames.authorizations).delete(scopeKey),
      );
    },
  );
}

export async function calculateOfflineAssetUsage(userId: string, partition?: OfflinePartition) {
  const records = await withOfflineTransaction(
    [offlineStoreNames.assetManifest, offlineStoreNames.assets],
    "readonly",
    async (transaction) => {
      const manifests = await idbRequest(
        transaction.objectStore(offlineStoreNames.assetManifest).getAll(),
      ) as OfflineAssetManifestEntry[];
      const assets = await idbRequest(
        transaction.objectStore(offlineStoreNames.assets).getAll(),
      ) as OfflineEncryptedAssetRecord[];
      return { assets, manifests };
    },
  );
  const localKeys = new Set(
    records.manifests
      .filter((manifest) => manifest.userId === userId && (!partition || entryScopeKey(manifest) === offlineScopeKey(partition)))
      .map((manifest) => manifest.localStorageKey),
  );
  return records.assets
    .filter((asset) => localKeys.has(asset.localStorageKey))
    .reduce((total, asset) => total + asset.encryptedSize, 0);
}

function entryScopeKey(entry: {
  membershipId: string;
  organizationId: string;
  userId: string;
}) {
  return offlineScopeKey(entry);
}

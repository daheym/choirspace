"use client";

import { isOfflineAssetReady } from "@/lib/offline/asset-store";
import { requireOfflineAuthorization } from "@/lib/offline/authorization";
import { readOfflinePackage, storeOfflineSnapshot } from "@/lib/offline/metadata-store";
import {
  loadPieceManifestForSync,
  recordOfflinePieceRefreshFailure,
  syncOfflinePiecePackage,
  syncRetainedOfflinePiecePackage,
} from "@/lib/offline/sync-manager";
import { announceOfflinePieceRefresh } from "@/lib/offline/runtime-events";
import { clearChoirspaceOfflinePartition } from "@/lib/pwa-cleanup";
import { automaticDownloadsAllowed } from "@/lib/offline/download-preference";
import { verifyOfflinePartition } from "@/lib/offline/verification";
import { reconcileOfflinePackageEntitlements } from "@/lib/offline/entitlement-reconciliation";
import { offlinePackageKey, type OfflinePiecePackageManifest } from "@/lib/offline/types";

const retainedRefreshes = new Map<string, Promise<void>>();

export function refreshRetainedOfflinePiece(manifest: OfflinePiecePackageManifest) {
  const packageKey = offlinePackageKey({ ...manifest, pieceId: manifest.piece.id });
  const running = retainedRefreshes.get(packageKey);
  if (running) return running;
  const operation = (async () => {
    if (!navigator.onLine || !(await automaticDownloadsAllowed(manifest))) return;
    const stored = await readOfflinePackage(packageKey);
    if (!stored?.sources.includes("manual")) return;
    announceOfflinePieceRefresh(packageKey, true);
    try {
      const refreshed = await fetchAuthorizedPieceManifest(manifest, fetch);
      if (!refreshed) throw new Error("offline_authorization_unreachable");
      await syncRetainedOfflinePiecePackage({ manifest: refreshed });
    } catch (error) {
      await recordOfflinePieceRefreshFailure(packageKey, error);
    } finally {
      announceOfflinePieceRefresh(packageKey, false);
    }
  })();
  retainedRefreshes.set(packageKey, operation);
  void operation.finally(() => {
    if (retainedRefreshes.get(packageKey) === operation) retainedRefreshes.delete(packageKey);
  }).catch(() => undefined);
  return operation;
}

async function fetchAuthorizedPieceManifest(manifest: OfflinePiecePackageManifest, fetcher: typeof fetch, explicitSave = false) {
  const verification = await verifyOfflinePartition(manifest, { fetcher });
  if (verification.kind === "rejected") {
    await clearChoirspaceOfflinePartition(manifest);
    throw new Error("offline_authorization_rejected");
  }
  if (verification.kind !== "verified") return null;
  const reconciled = await reconcileOfflinePackageEntitlements(verification.envelope, fetcher);
  await storeOfflineSnapshot(verification.envelope, manifest, { explicitSave });
  // Stable asset endpoints only; signing happens on an actual file cache miss.
  const refreshed = await loadPieceManifestForSync(
    { ...manifest, pieceId: manifest.piece.id }, fetcher, reconciled,
  );
  if (!refreshed) throw new Error("offline_authorization_rejected");
  return refreshed;
}

export async function retainOfflinePiece({
  manifest,
  fetcher = fetch,
  online = navigator.onLine,
  onProgress,
}: Readonly<{
  manifest: OfflinePiecePackageManifest;
  fetcher?: typeof fetch;
  online?: boolean;
  onProgress?: (completed: number, total: number) => void;
}>) {
  let nextManifest = manifest;
  let refreshedOnline = false;
  if (online) {
    const refreshed = await fetchAuthorizedPieceManifest(manifest, fetcher, true);
    if (refreshed) {
      nextManifest = refreshed;
      refreshedOnline = true;
    }
  }
  if (!refreshedOnline) {
    // Offline pinning may reuse a complete authorized copy, never download
    // missing files or turn a partial recent copy into a complete manual save.
    await requireOfflineAuthorization(manifest);
    const stored = await readOfflinePackage(offlinePackageKey({ ...manifest, pieceId: manifest.piece.id }));
    if (stored?.sources.includes("manual") && stored.error) {
      throw new Error("offline_package_refresh_requires_network");
    }
    if (stored && stored.manifest.generatedAt >= manifest.generatedAt) {
      nextManifest = stored.manifest;
    }
    const ready = await Promise.all(nextManifest.assets.map(isOfflineAssetReady));
    if (!ready.every(Boolean)) throw new Error("offline_package_incomplete");
  }
  await requireOfflineAuthorization(nextManifest);
  await navigator.storage?.persist?.().catch(() => false);
  return syncOfflinePiecePackage({
    fetcher,
    manifest: nextManifest,
    onProgress,
    source: "manual",
  });
}

"use client";

import { refreshSavedConcertAnnotations } from "@/lib/offline/concert-sync";
import {
  commitStagedOfflinePackage,
  deleteOfflinePackageAssets,
  discardStagedOfflineAssets,
  isOfflineAssetReady,
  stageEncryptedOfflineAsset,
} from "@/lib/offline/asset-store";
import { downloadPieceAssets } from "@/lib/offline/asset-resolver";
import {
  listOfflinePackages,
  readOfflinePackage,
  storeOfflineLastSyncAt,
  storeOfflinePackage,
} from "@/lib/offline/metadata-store";
import { isOfflinePiecePackageManifest } from "@/lib/offline/package-manifest";
import {
  offlineManifestKey,
  offlinePackageKey,
  type OfflinePackageSource,
  type OfflinePackageAssetDescriptor,
  type OfflinePiecePackageRecord,
  type OfflinePiecePackageManifest,
} from "@/lib/offline/types";
import type { OfflineSnapshotEnvelope } from "@/lib/pwa";
import { requireOfflineAuthorization } from "@/lib/offline/authorization";
import { cleanupLocalPieceCache } from "@/lib/offline/piece-cache-cleanup";
import { automaticDownloadsAllowed } from "@/lib/offline/download-preference";
import { isOfflineSavingPaused } from "@/lib/offline/storage-pause";
import { withPieceDownloadLock } from "@/lib/offline/download-lock";
import {
  announceAutomaticOfflineSyncProgress,
  announceOfflinePieceRefresh,
  type AutomaticOfflineSyncProgress,
} from "@/lib/offline/runtime-events";

export type AutomaticOfflineSyncResult = Readonly<{
  failedPieces: number;
  syncedPieces: number;
  totalPieces: number;
}>;

const automaticSyncOperations = new Map<
  string,
  Promise<AutomaticOfflineSyncResult>
>();

class OfflineDownloadDeferred extends Error {}

const initialRetryMs = 2 * 60_000;
const maximumRetryMs = 30 * 60_000;

export function syncOfflinePiecePackage(input: Readonly<{
  fetcher?: typeof fetch;
  manifest: OfflinePiecePackageManifest;
  onProgress?: (completed: number, total: number) => void;
  source: OfflinePackageSource;
}>) {
  const packageKey = offlinePackageKey({ ...input.manifest, pieceId: input.manifest.piece.id });
  return withPieceDownloadLock(packageKey, async () => {
    if (input.source === "automatic" && !(await automaticDownloadsAllowed(input.manifest))) {
      throw new Error("offline_saving_paused");
    }
    announceOfflinePieceRefresh(packageKey, true);
    try {
      return await syncOfflinePiecePackageUnlocked(input);
    } finally {
      announceOfflinePieceRefresh(packageKey, false);
    }
  });
}

// Maintenance must not turn an unpin that happened during metadata loading
// back into a manual save. Check the source under the same download lock.
export function syncRetainedOfflinePiecePackage(input: Readonly<{
  fetcher?: typeof fetch;
  manifest: OfflinePiecePackageManifest;
}>) {
  const packageKey = offlinePackageKey({ ...input.manifest, pieceId: input.manifest.piece.id });
  return withPieceDownloadLock(packageKey, async () => {
    const current = await readOfflinePackage(packageKey);
    if (!(await automaticDownloadsAllowed(input.manifest)) || !current?.sources.includes("manual")) return current;
    announceOfflinePieceRefresh(packageKey, true);
    try {
      return await syncOfflinePiecePackageUnlocked({ ...input, source: "manual", background: true });
    } finally {
      announceOfflinePieceRefresh(packageKey, false);
    }
  });
}

export function recordOfflinePieceRefreshFailure(packageKey: string, error: unknown) {
  if (error instanceof OfflineDownloadDeferred) return Promise.resolve();
  return withPieceDownloadLock(packageKey, async () => {
    const current = await readOfflinePackage(packageKey);
    if (!current?.sources.includes("manual")) return;
    await storeOfflinePackage({
      ...current,
      error: error instanceof Error ? error.message : "offline_package_refresh_failed",
      updatedAt: new Date().toISOString(),
    });
  });
}

async function syncOfflinePiecePackageUnlocked({
  fetcher = fetch,
  manifest,
  onProgress,
  source,
  background = source === "automatic",
}: Readonly<{
  background?: boolean;
  fetcher?: typeof fetch;
  manifest: OfflinePiecePackageManifest;
  onProgress?: (completed: number, total: number) => void;
  source: OfflinePackageSource;
}>) {
  const authorization = await requireOfflineAuthorization(manifest);
  const packageKey = offlinePackageKey({
    ...manifest,
    pieceId: manifest.piece.id,
  });
  const current = await readOfflinePackage(packageKey);
  const sources = uniqueSources([...(current?.sources ?? []), source]);
  // Metadata requests can complete out of order. A queued old page must never
  // replace a newer complete package that another synchronization committed.
  if (current?.status === "ready" && current.manifest.generatedAt > manifest.generatedAt) {
    const retained = {
      ...current,
      authorizationValidatedAt: authorization.lastOnlineVerifiedAt,
      sources,
    };
    await storeOfflinePackage(retained);
    return retained;
  }
  // Only delay background transfers. Manifest checks, revocations and user
  // saves still run. Compare revisions independently of ordering and titles.
  const revisions = JSON.stringify(manifest.assets
    .map(({ assetId, remoteFingerprint }) => [assetId, remoteFingerprint])
    .sort(([a], [b]) => a.localeCompare(b)));
  const retry = current?.downloadRetry?.revisions === revisions ? current.downloadRetry : undefined;
  if (background && retry) {
    const elapsed = Date.now() - retry.failedAt;
    if (elapsed >= 0 && elapsed < retry.delayMs) throw new OfflineDownloadDeferred();
  }
  if (current?.status !== "ready") {
    await storeOfflinePackage(packageRecord(manifest, {
      error: null,
      size: current?.size ?? 0,
      sources,
      status: "downloading",
    }, source === "automatic" ? null : current?.inactiveSince, authorization.lastOnlineVerifiedAt));
  }

  const stagedKeys: string[] = [];
  let completed = 0;
  const total = manifest.assets.length;
  onProgress?.(completed, total);
  try {
    const missing: OfflinePackageAssetDescriptor[] = [];
    for (const asset of manifest.assets) {
      if (await isOfflineAssetReady(asset)) {
        completed += 1;
        onProgress?.(completed, total);
      } else {
        missing.push(asset);
      }
    }

    // Allow an in-flight response to finish. Check again before each batch
    // and each object request, even if another tab changed the preference.
    const guardedFetch: typeof fetch = async (url, init) => {
      if (!(await automaticDownloadsAllowed(manifest))) throw new OfflineDownloadDeferred();
      return fetcher(url, init);
    };
    for await (const { descriptor, expectedSize, plaintext } of downloadPieceAssets(missing, background ? guardedFetch : fetcher)) {
      const staged = await stageEncryptedOfflineAsset({
        descriptor: { ...descriptor, expectedSize },
        packageKeys: [packageKey],
        plaintext,
      });
      stagedKeys.push(staged.stagingKey);
      completed += 1;
      onProgress?.(completed, total);
    }

    const record = await commitStagedOfflinePackage({
      record: packageRecord(manifest, {
        error: null,
        size: 0,
        sources,
        status: "ready",
      }, source === "automatic" ? null : current?.inactiveSince, authorization.lastOnlineVerifiedAt),
      requiredGroups: manifest.mixerSets
        .map((group) => ({
          logicalGroupId: group.id,
          manifestKeys: group.assetIds.map((assetId) => {
            const asset = manifest.assets.find((item) => item.assetId === assetId);
            if (!asset) throw new Error("offline_mixer_group_invalid");
            return offlineManifestKey(asset);
          }),
        })),
      stagingKeys: stagedKeys,
    });
    stagedKeys.length = 0;
    return record;
  } catch (error) {
    await discardStagedOfflineAssets(stagedKeys).catch(() => undefined);
    if (error instanceof OfflineDownloadDeferred) {
      if (current) await storeOfflinePackage(current);
      else await storeOfflinePackage(packageRecord(manifest, {
        error: null, size: 0, sources, status: "incomplete",
      }, null, authorization.lastOnlineVerifiedAt));
      throw error;
    }
    const failed = current?.status === "ready"
        ? { ...current, sources, error: error instanceof Error ? error.message : "offline_package_failed",
            updatedAt: new Date().toISOString() }
        : packageRecord(manifest, {
            error: error instanceof Error
              ? error.message
              : "offline_package_failed",
            size: current?.size ?? 0,
            sources,
            status: "error",
          }, current?.inactiveSince, authorization.lastOnlineVerifiedAt);
    await storeOfflinePackage({
      ...failed,
      downloadRetry: {
        revisions,
        delayMs: Math.min(maximumRetryMs, retry ? retry.delayMs * 2 : initialRetryMs),
        failedAt: Date.now(),
      },
    });
    throw error;
  }
}

export async function removeOfflinePieceSource(
  packageKey: string,
  source: OfflinePackageSource,
) {
  return withPieceDownloadLock(packageKey, () => removeOfflinePieceSourceUnlocked(packageKey, source));
}

async function removeOfflinePieceSourceUnlocked(packageKey: string, source: OfflinePackageSource) {
  const current = await readOfflinePackage(packageKey);
  if (!current) return;
  const sources = current.sources.filter((candidate) => candidate !== source);
  if (sources.length === 0) {
    await deleteOfflinePackageAssets(packageKey);
    return;
  }
  await storeOfflinePackage({
    ...current,
    sources,
    updatedAt: new Date().toISOString(),
  });
}

export async function removeOfflinePiecePackage(packageKey: string) {
  await withPieceDownloadLock(packageKey, () => deleteOfflinePackageAssets(packageKey));
}

type ReconciledPieces = ReadonlyMap<string, OfflinePiecePackageManifest | null>;

export async function loadPieceManifestForSync(
  { userId, membershipId, organizationId, ensembleId, pieceId }: Pick<
    OfflinePiecePackageRecord, "userId" | "membershipId" | "organizationId" | "ensembleId" | "pieceId"
  >,
  fetcher: typeof fetch,
  reconciled?: ReconciledPieces,
) {
  const expected = { userId, membershipId, organizationId, ensembleId, pieceId };
  const key = offlinePackageKey(expected);
  let manifest: unknown = reconciled?.get(key);
  if (manifest === null) return null;
  if (manifest === undefined) {
    const response = await fetcher(
      `/api/o/${organizationId}/e/${ensembleId}/pieces/${pieceId}/offline-package`,
      { cache: "no-store", credentials: "same-origin" },
    );
    if ([400, 401, 403, 404, 409, 410].includes(response.status)) {
      await removeOfflinePiecePackage(key);
      return null;
    }
    if (!response.ok) throw new Error("offline_package_refresh_failed");
    manifest = await response.json();
  }
  if (!isOfflinePiecePackageManifest(manifest, expected)) throw new Error("offline_package_refresh_invalid");
  return manifest;
}

export function syncAutomaticOfflinePieces(
  envelope: OfflineSnapshotEnvelope,
  fetcher: typeof fetch = fetch,
  reconciled?: ReconciledPieces,
) {
  const partition = { ...envelope.partition, organizationId: envelope.organizationId };
  if (isOfflineSavingPaused(partition)) {
    return Promise.resolve({ failedPieces: 0, syncedPieces: 0, totalPieces: 0 });
  }
  const syncKey = automaticSyncKey(envelope);
  const running = automaticSyncOperations.get(syncKey);
  if (running) return running;

  const operation = runAutomaticOfflinePieceSync(envelope, fetcher, reconciled).then(async (result) => {
    if (result.failedPieces === 0) {
      await cleanupLocalPieceCache(envelope).catch(() => undefined);
    }
    await refreshSavedConcertAnnotations(partition, fetcher);
    return result;
  });
  automaticSyncOperations.set(syncKey, operation);
  void operation.finally(() => {
    if (automaticSyncOperations.get(syncKey) === operation) {
      automaticSyncOperations.delete(syncKey);
    }
  }).catch(() => undefined);
  return operation;
}

async function runAutomaticOfflinePieceSync(
  envelope: OfflineSnapshotEnvelope,
  fetcher: typeof fetch,
  reconciled?: ReconciledPieces,
) {
  const { membershipId, userId } = envelope.partition;
  const progressBase = {
    membershipId,
    organizationId: envelope.organizationId,
    userId,
  } as const;
  const allowed = await automaticDownloadsAllowed(progressBase);
  const candidates = envelope.data.pieces
    .filter((piece) => piece.status === "in_progress")
    .flatMap((piece) => piece.ensembleIds.map((ensembleId) => ({ ensembleId, piece })));
  const byKey = new Map(candidates.map(({ ensembleId, piece }) => [
    offlinePackageKey({
      ensembleId,
      membershipId,
      organizationId: envelope.organizationId,
      pieceId: piece.id,
      userId,
    }), { ensembleId, piece },
  ]));
  const desiredPackages = Array.from(byKey.values());
  let failedPieces = 0;
  let syncedPieces = 0;

  const existingPackages = (await listOfflinePackages(userId)).filter(
    (record) =>
      record.organizationId === envelope.organizationId &&
      record.membershipId === membershipId,
  );
  for (const existingRecord of existingPackages) {
    if (isOfflineSavingPaused(progressBase)) break;
    let refreshing = false;
    try {
      const record = existingRecord;
      if (byKey.has(record.packageKey)) continue;
      // A newer package check wins over an older snapshot during a status edit.
      if (reconciled?.get(record.packageKey)?.piece.status === "in_progress") continue;

      // A former active package enters the recent cache without losing its
      // encrypted files. Manual pins continue to receive online freshness checks.
      if (record.sources.includes("automatic") && !record.inactiveSince) {
        await withPieceDownloadLock(record.packageKey, async () => {
          const latest = await readOfflinePackage(record.packageKey);
          if (latest?.sources.includes("automatic") && !latest.inactiveSince) {
            await storeOfflinePackage({ ...latest, inactiveSince: new Date().toISOString() });
          }
        });
      }
      if (!allowed || !record.sources.includes("manual") || !(await automaticDownloadsAllowed(progressBase))) continue;
      announceOfflinePieceRefresh(record.packageKey, true);
      refreshing = true;
      const manifest = await loadPieceManifestForSync(record, fetcher, reconciled);
      if (!manifest) continue;
      const saved = await syncRetainedOfflinePiecePackage({
        fetcher,
        manifest,
      });
      if (saved?.sources.includes("manual")) syncedPieces += 1;
    } catch (error) {
      // Keep the last complete package when refresh is unavailable.
      if (refreshing) failedPieces += 1;
      await recordOfflinePieceRefreshFailure(existingRecord.packageKey, error).catch(() => undefined);
    } finally {
      if (refreshing) announceOfflinePieceRefresh(existingRecord.packageKey, false);
    }
  }

  if (!allowed) {
    reportAutomaticSyncProgress({
      ...progressBase, completedAssets: 0, completedPieces: 0, currentPieceTitle: null,
      status: "complete", totalAssets: 0, totalPieces: 0,
    });
    return { failedPieces: 0, syncedPieces: 0, totalPieces: 0 };
  }
  // Retained pins outside the Learning list were already attempted above.
  // A failed refresh (including retry backoff) is not a successful sync.
  let completedPieces = syncedPieces + failedPieces;
  const totalPieces = desiredPackages.length + completedPieces;
  try {
    reportAutomaticSyncProgress({
      ...progressBase,
      completedAssets: 0,
      completedPieces,
      currentPieceTitle: null,
      status: "running",
      totalAssets: 0,
      totalPieces,
    });

    for (const { ensembleId, piece } of desiredPackages) {
      if (!(await automaticDownloadsAllowed(progressBase)) ||
          (typeof navigator !== "undefined" && navigator.onLine === false)) break;
      const expected = {
        ensembleId,
        membershipId,
        organizationId: envelope.organizationId,
        pieceId: piece.id,
        userId,
      };
      let completedAssets = 0;
      let totalAssets = 0;
      const reportPieceProgress = () => reportAutomaticSyncProgress({
        ...progressBase,
        completedAssets,
        completedPieces,
        currentPieceTitle: piece.title,
        status: "running",
        totalAssets,
        totalPieces,
      });
      reportPieceProgress();
      try {
        const manifest = await loadPieceManifestForSync(expected, fetcher, reconciled);
        if (!manifest) {
          failedPieces += 1;
          continue;
        }
        if (manifest.piece.status !== "in_progress") {
          // A status edit between selection and transfer cancels automatic
          // preparation. Continue to honour a separate manual pin.
          await syncRetainedOfflinePiecePackage({ manifest, fetcher });
          failedPieces += 1;
          continue;
        }
        const syncInput = {
          fetcher,
          manifest,
          onProgress: (completed: number, total: number) => {
            completedAssets = completed;
            totalAssets = total;
            reportPieceProgress();
          },
        };
        await syncOfflinePiecePackage({ ...syncInput, source: "automatic" });
        syncedPieces += 1;
      } catch (error) {
        // Automatic downloads are best-effort and must not interrupt navigation.
        await recordOfflinePieceRefreshFailure(offlinePackageKey(expected), error).catch(() => undefined);
        failedPieces += 1;
        if (error instanceof Error && (error.name === "QuotaExceededError" || error.name === "AbortError")) break;
      } finally {
        completedPieces += 1;
        reportAutomaticSyncProgress({
          ...progressBase,
          completedAssets: 0,
          completedPieces,
          currentPieceTitle: null,
          status: "running",
          totalAssets: 0,
          totalPieces,
        });
      }
    }

    if (!(await automaticDownloadsAllowed(progressBase))) {
      reportAutomaticSyncProgress({
        ...progressBase, completedAssets: 0, completedPieces, currentPieceTitle: null,
        status: "complete", totalAssets: 0, totalPieces,
      });
      return { syncedPieces, failedPieces: 0, totalPieces };
    }
    failedPieces += totalPieces - completedPieces;
    if (failedPieces === 0) await storeOfflineLastSyncAt(userId);
    reportAutomaticSyncProgress({
      ...progressBase,
      completedAssets: 0,
      completedPieces,
      currentPieceTitle: null,
      status: failedPieces === 0 ? "complete" : "error",
      failedPieces,
      totalAssets: 0,
      totalPieces,
    });
    return {
      failedPieces,
      syncedPieces,
      totalPieces,
    };
  } catch (error) {
    reportAutomaticSyncProgress({
      ...progressBase,
      completedAssets: 0,
      completedPieces,
      currentPieceTitle: null,
      status: "error",
      totalAssets: 0,
      totalPieces,
    });
    throw error;
  }
}

function automaticSyncKey(envelope: OfflineSnapshotEnvelope) {
  return `${envelope.partition.userId}:${envelope.organizationId}:${envelope.partition.membershipId}`;
}

function reportAutomaticSyncProgress(progress: AutomaticOfflineSyncProgress) {
  if (typeof window !== "undefined") {
    announceAutomaticOfflineSyncProgress(progress);
  }
}

function packageRecord(
  manifest: OfflinePiecePackageManifest,
  state: Pick<OfflinePiecePackageRecord, "error" | "size" | "sources" | "status">,
  inactiveSince?: string | null,
  authorizationValidatedAt?: string,
) {
  return {
    authorizationValidatedAt,
    ensembleId: manifest.ensembleId,
    error: state.error,
    inactiveSince: inactiveSince ?? null,
    manifest,
    membershipId: manifest.membershipId,
    organizationId: manifest.organizationId,
    packageKey: offlinePackageKey({
      ...manifest,
      pieceId: manifest.piece.id,
    }),
    pieceId: manifest.piece.id,
    pieceTitle: manifest.piece.title,
    size: state.size,
    sources: state.sources,
    status: state.status,
    updatedAt: new Date().toISOString(),
    userId: manifest.userId,
  } as const;
}

function uniqueSources(values: readonly OfflinePackageSource[]) {
  return Array.from(new Set(values)).sort() as OfflinePackageSource[];
}

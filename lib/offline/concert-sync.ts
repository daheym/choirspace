"use client";

import { isPdfAnnotation } from "@/lib/pdf-annotations/model";
import {
  commitStagedOfflinePackage,
  deleteOfflinePackageAssets,
  discardStagedOfflineAssets,
  isOfflineAssetReady,
  stageEncryptedOfflineAsset,
} from "@/lib/offline/asset-store";
import { downloadPracticeAssetBytes } from "@/lib/offline/asset-resolver";
import { requireOfflineAuthorization } from "@/lib/offline/authorization";
import { withPieceCacheScopeLock } from "@/lib/offline/download-lock";
import { isOfflineSavingPaused } from "@/lib/offline/storage-pause";
import {
  isOfflineConcertPackageManifest,
  isOfflineConcertReady,
} from "@/lib/offline/concert-package";
import {
  listOfflineConcertPackages,
  readOfflineConcertPackage,
  storeOfflineConcertPackage,
} from "@/lib/offline/metadata-store";
import {
  offlineConcertPackageKey,
  offlineScopeKey,
  type OfflineConcertPackageManifest,
  type OfflineConcertPackageRecord,
} from "@/lib/offline/types";

export async function syncOfflineConcertPackage({
  fetcher = fetch,
  manifest,
  onProgress,
}: Readonly<{
  fetcher?: typeof fetch;
  manifest: OfflineConcertPackageManifest;
  onProgress?: (completed: number, total: number) => void;
}>) {
  if (!isOfflineConcertPackageManifest(manifest) || !isOfflineConcertReady(manifest)) {
    throw new TypeError("offline_concert_package_incomplete");
  }
  const authorization = await requireOfflineAuthorization(manifest);
  const packageKey = offlineConcertPackageKey({
    ...manifest,
    concertId: manifest.concert.id,
    ensembleId: manifest.ensemble.id,
  });
  // Refresh structured marks independently of immutable PDF bytes. No mutation
  // queue exists, and caller-provided snapshots never authorize a shared write.
  try {
    manifest = await refreshConcertAnnotationSnapshot(manifest, fetcher);
  } catch (error) {
    if (error instanceof Error && error.message === "offline_concert_annotations_revoked") {
      await removeOfflineConcertPackage(packageKey);
    }
    throw error;
  }
  const current = await readOfflineConcertPackage(packageKey);
  if (current?.status !== "ready") {
    await storeOfflineConcertPackage(concertRecord(manifest, {
      error: null,
      size: current?.size ?? 0,
      status: "downloading",
    }, authorization.lastOnlineVerifiedAt));
  }

  const stagingKeys: string[] = [];
  let completed = 0;
  onProgress?.(completed, manifest.assets.length);
  try {
    for (const asset of manifest.assets) {
      if (!(await isOfflineAssetReady(asset))) {
        const { expectedSize, plaintext } = await downloadPracticeAssetBytes(
          asset,
          fetcher,
        );
        const staged = await stageEncryptedOfflineAsset({
          descriptor: { ...asset, expectedSize },
          packageKeys: [packageKey],
          plaintext,
        });
        stagingKeys.push(staged.stagingKey);
      }
      completed += 1;
      onProgress?.(completed, manifest.assets.length);
    }

    const record = await commitStagedOfflinePackage({
      record: concertRecord(manifest, {
        error: null,
        size: 0,
        status: "ready",
      }, authorization.lastOnlineVerifiedAt),
      stagingKeys,
    });
    stagingKeys.length = 0;
    return record as OfflineConcertPackageRecord;
  } catch (error) {
    await discardStagedOfflineAssets(stagingKeys).catch(() => undefined);
    await storeOfflineConcertPackage(
      current?.status === "ready"
        ? { ...current, updatedAt: new Date().toISOString() }
        : concertRecord(manifest, {
            error: error instanceof Error
              ? error.message
              : "offline_concert_package_failed",
            size: current?.size ?? 0,
            status: "error",
          }, authorization.lastOnlineVerifiedAt),
    );
    throw error;
  }
}

export function removeOfflineConcertPackage(packageKey: string) {
  return deleteOfflinePackageAssets(packageKey);
}

function concertRecord(
  manifest: OfflineConcertPackageManifest,
  state: Pick<OfflineConcertPackageRecord, "error" | "size" | "status">,
  authorizationValidatedAt?: string,
): OfflineConcertPackageRecord {
  return {
    authorizationValidatedAt,
    concertId: manifest.concert.id,
    concertTitle: manifest.concert.title,
    ensembleId: manifest.ensemble.id,
    error: state.error,
    manifest,
    membershipId: manifest.membershipId,
    organizationId: manifest.organizationId,
    packageKey: offlineConcertPackageKey({
      ...manifest,
      concertId: manifest.concert.id,
      ensembleId: manifest.ensemble.id,
    }),
    packageKind: "concert",
    size: state.size,
    status: state.status,
    updatedAt: new Date().toISOString(),
    userId: manifest.userId,
  };
}

async function refreshConcertAnnotationSnapshot(manifest: OfflineConcertPackageManifest, fetcher: typeof fetch) {
  const scores = new Map(manifest.program.flatMap((item) => item.score?.kind === "pdf" ? [[item.score.fileId, item.score] as const] : []));
  const refreshed = new Map<string, NonNullable<OfflineConcertPackageManifest["program"][number]["score"]>>();
  for (const score of scores.values()) {
    const response = await fetcher(`/api/o/${manifest.organizationId}/e/${manifest.ensemble.id}/pieces/${score.pieceId}/pdf-annotations/${score.fileId}`, { cache: "no-store", credentials: "same-origin" });
    if ([401, 403, 404, 410].includes(response.status)) throw new Error("offline_concert_annotations_revoked");
    if (!response.ok) throw new Error("offline_concert_annotations_unavailable");
    const payload = await response.json();
    if (!Array.isArray(payload.annotations) || !payload.annotations.every((annotation: unknown) =>
      isPdfAnnotation(annotation) && annotation.organizationId === manifest.organizationId &&
      annotation.pieceFileId === score.fileId &&
      (annotation.layerType === "shared" ? Boolean(annotation.layerId) : annotation.userId === manifest.userId)
    )) throw new Error("offline_concert_annotations_invalid");
    refreshed.set(score.fileId, { ...score, annotations: payload.annotations, canEditSharedAnnotations: payload.canEditShared === true });
  }
  const next = { ...manifest, generatedAt: new Date().toISOString(), program: manifest.program.map((item) => ({ ...item, score: item.score ? refreshed.get(item.score.fileId) ?? item.score : null })) };
  if (!isOfflineConcertPackageManifest(next)) throw new Error("offline_concert_annotations_invalid");
  return next;
}

export async function refreshSavedConcertAnnotations(
  partition: { userId: string; organizationId: string; membershipId: string },
  fetcher: typeof fetch,
) {
  if (isOfflineSavingPaused(partition)) return;
  await withPieceCacheScopeLock(offlineScopeKey(partition), async () => {
    for (const record of await listOfflineConcertPackages(partition.userId)) {
      if (isOfflineSavingPaused(partition)) return;
      if (record.organizationId !== partition.organizationId || record.membershipId !== partition.membershipId || record.status !== "ready") continue;
      // A transient fetch failure retains the previous complete snapshot. Explicit
      // file-access denial removes the package inside syncOfflineConcertPackage.
      await syncOfflineConcertPackage({ manifest: record.manifest, fetcher }).catch(() => undefined);
    }
  });
}

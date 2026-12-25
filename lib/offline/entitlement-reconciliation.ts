"use client";

import {
  deleteOfflinePackageAssets,
  revalidateOfflinePieceAssets,
} from "@/lib/offline/asset-store";
import { withPieceDownloadLock } from "@/lib/offline/download-lock";
import {
  listOfflineConcertPackages,
  listOfflinePackages,
  readOfflinePackage,
  storeOfflineConcertPackage,
  storeOfflinePackage,
} from "@/lib/offline/metadata-store";
import { isOfflinePiecePackageManifest } from "@/lib/offline/package-manifest";
import {
  offlinePackageKey,
  type OfflineConcertPackageRecord,
  type OfflinePiecePackageManifest,
  type OfflinePiecePackageRecord,
} from "@/lib/offline/types";
import type { OfflineSnapshotEnvelope } from "@/lib/pwa";

const authorizationLossStatuses = new Set([400, 401, 403, 404, 409, 410]);
const fingerprintPattern = /^sha256:[0-9a-f]{64}$/u;

export async function reconcileOfflinePackageEntitlements(
  envelope: OfflineSnapshotEnvelope,
  fetcher: typeof fetch = fetch,
) {
  const { membershipId, userId } = envelope.partition;
  // Pass results only to the refresh in this sync. A denial must not be
  // retried just because the snapshot still lists the Piece as active.
  const reconciled = new Map<string, OfflinePiecePackageManifest | null>();
  const [pieces, concerts] = await Promise.all([
    listOfflinePackages(userId),
    listOfflineConcertPackages(userId),
  ]);

  for (const record of pieces) {
    if (
      record.organizationId !== envelope.organizationId ||
      record.membershipId !== membershipId
    ) continue;
    const manifest = await reconcilePiece(record, envelope.authority.validatedAt, fetcher);
    reconciled.set(offlinePackageKey(record), manifest);
  }

  for (const record of concerts) {
    if (
      record.organizationId !== envelope.organizationId ||
      record.membershipId !== membershipId
    ) continue;
    await reconcileConcert(record, envelope.authority.validatedAt, fetcher);
  }
  return reconciled;
}

async function reconcilePiece(
  record: OfflinePiecePackageRecord,
  authorizationValidatedAt: string,
  fetcher: typeof fetch,
) {
  const response = await fetcher(
    `/api/o/${record.organizationId}/e/${record.ensembleId}/pieces/${record.pieceId}/offline-package`,
    { cache: "no-store", credentials: "same-origin" },
  );
  if (authorizationLossStatuses.has(response.status)) {
    await withPieceDownloadLock(record.packageKey, () => deleteOfflinePackageAssets(record.packageKey));
    return null;
  }
  if (!response.ok) {
    throw new Error("offline_package_entitlement_unreachable");
  }

  const manifest: unknown = await response.json();
  if (
    !isOfflinePiecePackageManifest(manifest, {
      ensembleId: record.ensembleId,
      membershipId: record.membershipId,
      organizationId: record.organizationId,
      pieceId: record.pieceId,
      userId: record.userId,
    }) ||
    typeof manifest.entitlementFingerprint !== "string" ||
    !fingerprintPattern.test(manifest.entitlementFingerprint)
  ) {
    throw new Error("offline_package_entitlement_invalid");
  }

  const revisions = manifest.authorizedAssetRevisions;
  await withPieceDownloadLock(record.packageKey, async () => {
    if (revisions) {
      await revalidateOfflinePieceAssets(record.packageKey, manifest, revisions, authorizationValidatedAt);
      return;
    }
    // Mixed deployments can still return the original whole-package proof.
    const current = await readOfflinePackage(record.packageKey);
    if (!current ||
        (current.authorizationValidatedAt && current.authorizationValidatedAt > authorizationValidatedAt) ||
        current.manifest.generatedAt > manifest.generatedAt) return;
    if (current.manifest.entitlementFingerprint !== manifest.entitlementFingerprint) {
      await deleteOfflinePackageAssets(record.packageKey);
      return;
    }
    await storeOfflinePackage({
      ...current,
      authorizationValidatedAt,
      manifest,
      pieceTitle: manifest.piece.title,
    });
  });
  return manifest;
}

async function reconcileConcert(
  record: OfflineConcertPackageRecord,
  authorizationValidatedAt: string,
  fetcher: typeof fetch,
) {
  const response = await fetcher(
    `/api/o/${record.organizationId}/e/${record.ensembleId}/concerts/${record.concertId}/offline-authorization`,
    { cache: "no-store", credentials: "same-origin" },
  );
  if (authorizationLossStatuses.has(response.status)) {
    await deleteOfflinePackageAssets(record.packageKey);
    return;
  }
  if (!response.ok) {
    throw new Error("offline_concert_entitlement_unreachable");
  }

  const payload: unknown = await response.json();
  if (
    typeof payload !== "object" ||
    payload === null ||
    Array.isArray(payload) ||
    !("programFingerprint" in payload) ||
    typeof payload.programFingerprint !== "string" ||
    !fingerprintPattern.test(payload.programFingerprint)
  ) {
    throw new Error("offline_concert_entitlement_invalid");
  }

  if (record.manifest.programFingerprint !== payload.programFingerprint) {
    await deleteOfflinePackageAssets(record.packageKey);
    return;
  }

  await storeOfflineConcertPackage({
    ...record,
    authorizationValidatedAt,
    updatedAt: new Date().toISOString(),
  });
}

import { ORGANIZATION_SETTINGS_ID } from "@/lib/organization/constants";
import { isPdfAnnotation } from "@/lib/pdf-annotations/model";
import { isCanonicalPwaUuid } from "@/lib/pwa";
import type {
  OfflineConcertPackageManifest,
  OfflinePackageAssetDescriptor,
} from "@/lib/offline/types";
import type { OfflinePartition } from "@/lib/pwa";

const fingerprintPattern = /^sha256:[0-9a-f]{64}$/;

export function isOfflineConcertPackageManifest(
  value: unknown,
  expected?: Partial<OfflinePartition & { concertId: string; ensembleId: string }>,
): value is OfflineConcertPackageManifest {
  if (!isRecord(value) || value.packageVersion !== 1) return false;
  if (
    value.organizationId !== ORGANIZATION_SETTINGS_ID ||
    !isCanonicalPwaUuid(value.membershipId) ||
    !isCanonicalPwaUuid(value.userId) ||
    !isIsoDateTime(value.generatedAt) ||
    !fingerprintPattern.test(String(value.programFingerprint)) ||
    !isRecord(value.concert) ||
    !isCanonicalPwaUuid(value.concert.id) ||
    typeof value.concert.title !== "string" ||
    !isRecord(value.ensemble) ||
    !isCanonicalPwaUuid(value.ensemble.id) ||
    typeof value.ensemble.name !== "string" ||
    !Array.isArray(value.assets) ||
    !Array.isArray(value.program) ||
    value.program.length > 500 ||
    !matchesExpected(value, expected)
  ) return false;

  const assets = value.assets;
  const assetIds = new Set<string>();
  for (const asset of assets) {
    if (!isConcertAsset(asset, value) || assetIds.has(asset.assetId)) return false;
    assetIds.add(asset.assetId);
  }

  const itemIds = new Set<string>();
  const orders = new Set<number>();
  const usedAssetIds = new Set<string>();
  for (const item of value.program) {
    if (
      !isRecord(item) ||
      !isCanonicalPwaUuid(item.id) ||
      itemIds.has(item.id) ||
      typeof item.title !== "string" ||
      !item.title.trim() ||
      (item.isEncore !== undefined && typeof item.isEncore !== "boolean") ||
      !Number.isSafeInteger(item.sortOrder) ||
      Number(item.sortOrder) <= 0 ||
      orders.has(Number(item.sortOrder))
    ) return false;
    itemIds.add(item.id);
    orders.add(Number(item.sortOrder));

    if (
      item.itemType !== "piece" &&
      item.itemType !== "break" &&
      item.itemType !== "song"
    ) return false;
    if (item.itemType !== "piece") {
      if (item.piece !== null || item.score !== null || item.isEncore === true) return false;
      continue;
    }
    if (
      item.itemType !== "piece" ||
      !isPiece(item.piece) ||
      (item.score !== null && !isConcertScore(item.score, item.piece.id, value))
    ) return false;
    if (item.score) {
      usedAssetIds.add(String((item.score as Record<string, unknown>).fileId));
    }
  }

  return usedAssetIds.size === assetIds.size &&
    [...assetIds].every((assetId) => usedAssetIds.has(assetId));
}

export function isOfflineConcertReady(manifest: OfflineConcertPackageManifest) {
  return manifest.program.every(
    (item) => item.itemType !== "piece" || item.score !== null,
  ) && manifest.assets.length ===
    new Set(manifest.assets.map((asset) => asset.assetId)).size;
}

function isConcertAsset(
  value: unknown,
  manifest: Record<string, unknown>,
): value is OfflinePackageAssetDescriptor {
  return isRecord(value) &&
    isCanonicalPwaUuid(value.assetId) &&
    (value.assetType === "pdf" || value.assetType === "musicxml") &&
    value.ensembleId === (manifest.ensemble as Record<string, unknown>).id &&
    value.membershipId === manifest.membershipId &&
    value.organizationId === manifest.organizationId &&
    value.userId === manifest.userId &&
    isCanonicalPwaUuid(value.pieceId) &&
    (value.expectedSize === null ||
      (Number.isSafeInteger(value.expectedSize) && Number(value.expectedSize) > 0)) &&
    value.logicalGroupId === null &&
    typeof value.mimeType === "string" &&
    typeof value.title === "string" &&
    fingerprintPattern.test(String(value.remoteFingerprint)) &&
    value.downloadUrl === `/api/o/${value.organizationId}/e/${value.ensembleId}/pieces/${value.pieceId}/offline-assets/${value.assetId}`;
}

function isPiece(value: unknown): value is {
  composer: string | null;
  id: string;
  slug: string;
  title: string;
} {
  return isRecord(value) &&
    isCanonicalPwaUuid(value.id) &&
    (value.composer === null || typeof value.composer === "string") &&
    typeof value.slug === "string" &&
    typeof value.title === "string";
}

function isConcertScore(
  value: unknown,
  pieceId: string,
  manifest: Record<string, unknown>,
) {
  if (
    !isRecord(value) ||
    (value.canEditSharedAnnotations !== undefined && typeof value.canEditSharedAnnotations !== "boolean") ||
    !isCanonicalPwaUuid(value.fileId) ||
    value.pieceId !== pieceId ||
    (value.kind !== "pdf" && value.kind !== "musicxml") ||
    typeof value.title !== "string" ||
    !Array.isArray(value.annotations) ||
    !isConcertAsset(value.descriptor, manifest) ||
    value.descriptor.assetId !== value.fileId ||
    value.descriptor.pieceId !== pieceId ||
    value.descriptor.assetType !== value.kind
  ) return false;
  return value.annotations.every((annotation) =>
    isPdfAnnotation(annotation) &&
    value.kind === "pdf" &&
    annotation.pieceFileId === value.fileId &&
    annotation.organizationId === manifest.organizationId &&
    (annotation.layerType === "shared" ? Boolean(annotation.layerId) : annotation.userId === manifest.userId)
  );
}

function matchesExpected(
  value: Record<string, unknown>,
  expected: Parameters<typeof isOfflineConcertPackageManifest>[1],
) {
  if (!expected) return true;
  return Object.entries(expected).every(([key, expectedValue]) => {
    if (expectedValue === undefined) return true;
    if (key === "concertId") {
      return isRecord(value.concert) && value.concert.id === expectedValue;
    }
    if (key === "ensembleId") {
      return isRecord(value.ensemble) && value.ensemble.id === expectedValue;
    }
    return value[key] === expectedValue;
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isIsoDateTime(value: unknown) {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

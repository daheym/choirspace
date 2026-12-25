import { ORGANIZATION_SETTINGS_ID } from "@/lib/organization/constants";
import type { OfflinePiecePackageManifest } from "@/lib/offline/types";
import { isCanonicalPwaUuid } from "@/lib/pwa";
import { isPdfAnnotation } from "@/lib/pdf-annotations/model";

const fingerprintPattern = /^sha256:[0-9a-f]{64}$/u;

export function isOfflinePiecePackageManifest(
  value: unknown,
  expected?: Partial<{
    ensembleId: string;
    membershipId: string;
    organizationId: string;
    pieceId: string;
    userId: string;
  }>,
): value is OfflinePiecePackageManifest {
  if (!isRecord(value) || value.packageVersion !== 1) return false;
  const piece = value.piece;
  const assets = value.assets;
  const authorizedAssetRevisions = value.authorizedAssetRevisions;
  const annotations = value.annotations;
  const measureMaps = value.measureMaps;
  const mixerSets = value.mixerSets;
  const musicXmlPlaybackAssetIds = value.musicXmlPlaybackAssetIds;
  const musicXmlScoreFollowingAssetIds = value.musicXmlScoreFollowingAssetIds;
  const musicXmlPlaybackMappings = value.musicXmlPlaybackMappings;
  const musicXmlPlaybackTempoSettings = value.musicXmlPlaybackTempoSettings;
  const practiceSections = value.practiceSections;
  if (
    (value.canEditSharedAnnotations !== undefined && typeof value.canEditSharedAnnotations !== "boolean") ||
    value.organizationId !== ORGANIZATION_SETTINGS_ID ||
    !isCanonicalPwaUuid(value.membershipId) ||
    !isCanonicalPwaUuid(value.userId) ||
    !isCanonicalPwaUuid(value.ensembleId) ||
    !isIsoDateTime(value.generatedAt) ||
    (value.entitlementFingerprint !== undefined &&
      (typeof value.entitlementFingerprint !== "string" ||
        !fingerprintPattern.test(value.entitlementFingerprint))) ||
    !matchesExpected(value, expected) ||
    !isRecord(piece) ||
    !isCanonicalPwaUuid(piece.id) ||
    typeof piece.title !== "string" ||
    typeof piece.slug !== "string" ||
    !isStringOrNull(piece.composer) ||
    !isStringOrNull(piece.practiceNote) ||
    !isStringOrNull(piece.status) ||
    (expected?.pieceId !== undefined && piece.id !== expected.pieceId) ||
    !Array.isArray(assets) ||
    (annotations !== undefined && !Array.isArray(annotations)) ||
    !Array.isArray(measureMaps) ||
    !Array.isArray(mixerSets) ||
    (value.memberVoiceGroupId !== undefined &&
      !isCanonicalUuidOrNull(value.memberVoiceGroupId)) ||
    (musicXmlPlaybackAssetIds !== undefined &&
      !Array.isArray(musicXmlPlaybackAssetIds)) ||
    (musicXmlScoreFollowingAssetIds !== undefined &&
      !Array.isArray(musicXmlScoreFollowingAssetIds)) ||
    (musicXmlPlaybackMappings !== undefined &&
      !isRecord(musicXmlPlaybackMappings)) ||
    (musicXmlPlaybackTempoSettings !== undefined && !isRecord(musicXmlPlaybackTempoSettings)) ||
    (value.musicXmlScoreFollowingEnabled !== undefined &&
      typeof value.musicXmlScoreFollowingEnabled !== "boolean") ||
    !Array.isArray(practiceSections)
  ) return false;

  if (value.guidedPractice !== undefined) {
    const guided = value.guidedPractice;
    if (!isRecord(guided) || !Array.isArray(guided.assetIds) || !Array.isArray(guided.sectionIds) ||
      !guided.assetIds.every(id => isCanonicalPwaUuid(id) && assets.some(asset => isRecord(asset) && asset.assetId === id)) ||
      !guided.sectionIds.every(id => isCanonicalPwaUuid(id) && practiceSections.some(section => isRecord(section) && section.id === id))) return false;
  }

  const assetIds = new Set<string>();
  if (authorizedAssetRevisions !== undefined && (
    !isRecord(authorizedAssetRevisions) ||
    !Object.entries(authorizedAssetRevisions).every(([id, fingerprint]) =>
      isCanonicalPwaUuid(id) && typeof fingerprint === "string" && fingerprintPattern.test(fingerprint))
  )) return false;
  for (const assetId of musicXmlScoreFollowingAssetIds ?? []) {
    if (!isCanonicalPwaUuid(assetId) || !musicXmlPlaybackAssetIds?.includes(assetId)) return false;
  }
  for (const asset of assets) {
    if (
      !isRecord(asset) ||
      !isCanonicalPwaUuid(asset.assetId) ||
      assetIds.has(asset.assetId) ||
      !["audio", "musicxml", "other", "pdf"].includes(String(asset.assetType)) ||
      asset.ensembleId !== value.ensembleId ||
      asset.membershipId !== value.membershipId ||
      asset.organizationId !== value.organizationId ||
      asset.pieceId !== piece.id ||
      asset.userId !== value.userId ||
      !isSizeOrNull(asset.expectedSize) ||
      !isCanonicalUuidOrNull(asset.logicalGroupId) ||
      typeof asset.mimeType !== "string" ||
      typeof asset.title !== "string" ||
      typeof asset.remoteFingerprint !== "string" ||
      !fingerprintPattern.test(asset.remoteFingerprint) ||
      (authorizedAssetRevisions !== undefined &&
        authorizedAssetRevisions[asset.assetId] !== asset.remoteFingerprint) ||
      asset.downloadUrl !== expectedDownloadUrl(
        value.organizationId,
        value.ensembleId,
        piece.id,
        asset.assetId,
      )
    ) return false;
    assetIds.add(asset.assetId);
  }

  const productionMusicXmlIds = new Set<string>();
  for (const assetId of musicXmlPlaybackAssetIds ?? []) {
    if (
      typeof assetId !== "string" ||
      productionMusicXmlIds.has(assetId) ||
      !assets.some(
        (asset) =>
          isRecord(asset) &&
          asset.assetId === assetId &&
          asset.assetType === "musicxml",
      )
    ) return false;
    productionMusicXmlIds.add(assetId);
  }
  for (const [assetId, mappings] of Object.entries(musicXmlPlaybackMappings ?? {})) {
    if (!productionMusicXmlIds.has(assetId) || !isRecord(mappings)) return false;
    for (const mapping of Object.values(mappings)) {
      if (
        !isRecord(mapping) ||
        !["voice", "accompaniment", "ensemble", "unspecified"].includes(String(mapping.role)) ||
        (mapping.voiceGroupId !== undefined &&
          !isCanonicalUuidOrNull(mapping.voiceGroupId))
      ) return false;
    }
  }

  const annotationIds = new Set<string>();
  for (const [assetId, tempo] of Object.entries(musicXmlPlaybackTempoSettings ?? {})) {
    if (!productionMusicXmlIds.has(assetId) || !isRecord(tempo) ||
      !isTempoBpm(tempo.defaultTempoBpm) || !isTempoBpm(tempo.minTempoBpm) || !isTempoBpm(tempo.maxTempoBpm) ||
      tempo.minTempoBpm > tempo.defaultTempoBpm || tempo.defaultTempoBpm > tempo.maxTempoBpm) return false;
  }
  for (const annotation of annotations ?? []) {
    if (
      !isPdfAnnotation(annotation) ||
      annotationIds.has(annotation.id) ||
      annotation.organizationId !== value.organizationId ||
      (annotation.layerType === "shared" ? !annotation.layerId : annotation.userId !== value.userId) ||
      !assets.some(
        (asset) =>
          isRecord(asset) &&
          asset.assetType === "pdf" &&
          asset.assetId === annotation.pieceFileId,
      )
    ) return false;
    annotationIds.add(annotation.id);
  }

  const groupIds = new Set<string>();
  for (const group of mixerSets) {
    if (
      !isRecord(group) ||
      !isCanonicalPwaUuid(group.id) ||
      groupIds.has(group.id) ||
      typeof group.name !== "string" ||
      !isCanonicalUuidOrNull(group.measureMapId) ||
      !Array.isArray(group.assetIds) ||
      !Array.isArray(group.mapEntries) ||
      !group.mapEntries.every(isMeasureMapEntry) ||
      !Array.isArray(group.tracks) ||
      !group.tracks.every((track) =>
        isRecord(track) &&
        isCanonicalPwaUuid(track.id) &&
        isCanonicalPwaUuid(track.assetId) &&
        Array.isArray(group.assetIds) &&
        group.assetIds.includes(track.assetId) &&
        typeof track.durationSeconds === "number" &&
        track.durationSeconds > 0 &&
        typeof track.label === "string" &&
        (track.role === "voice" || track.role === "accompaniment") &&
        isCanonicalUuidOrNull(track.voiceGroupId) &&
        (track.voiceGroupLabel === undefined || isStringOrNull(track.voiceGroupLabel))
      ) ||
      group.assetIds.length === 0 ||
      new Set(group.assetIds).size !== group.assetIds.length ||
      !group.assetIds.every(
        (assetId) =>
          isCanonicalPwaUuid(assetId) &&
          assetIds.has(assetId) &&
          assets.some(
            (asset) =>
              isRecord(asset) &&
              asset.assetId === assetId &&
              asset.logicalGroupId === group.id,
          ),
      )
    ) return false;
    groupIds.add(group.id);
  }
  return measureMaps.every((map) =>
    isRecord(map) &&
    isCanonicalPwaUuid(map.audioAssetId) &&
    assetIds.has(map.audioAssetId) &&
    isNumberOrNull(map.loopEndTrimMs) &&
    Array.isArray(map.entries) &&
    map.entries.every(isMeasureMapEntry)
  ) && practiceSections.every((section) =>
    isRecord(section) &&
    (section.isStandalone === undefined || typeof section.isStandalone === "boolean") &&
    (section.musicXmlDefaultTempoBpm === undefined || section.musicXmlDefaultTempoBpm === null || isTempoBpm(section.musicXmlDefaultTempoBpm)) &&
    isCanonicalPwaUuid(section.id) &&
    typeof section.title === "string" &&
    isStringOrNull(section.description) &&
    isCanonicalUuidOrNull(section.audioAssetId) &&
    isCanonicalUuidOrNull(section.musicXmlAssetId) &&
    isNumberOrNull(section.audioStartSeconds) &&
    isNumberOrNull(section.audioEndSeconds) &&
    isNumberOrNull(section.defaultTempoPercent) &&
    isNumberOrNull(section.startMeasure) &&
    isNumberOrNull(section.endMeasure)
  ) && assets.every(
    (asset) =>
      isRecord(asset) &&
      (asset.logicalGroupId === null ||
        (typeof asset.logicalGroupId === "string" &&
          groupIds.has(asset.logicalGroupId))),
  );
}

function expectedDownloadUrl(
  organizationId: unknown,
  ensembleId: unknown,
  pieceId: unknown,
  assetId: string,
) {
  return `/api/o/${organizationId}/e/${ensembleId}/pieces/${pieceId}/offline-assets/${assetId}`;
}

function matchesExpected(
  value: Record<string, unknown>,
  expected: Parameters<typeof isOfflinePiecePackageManifest>[1],
) {
  return !expected || Object.entries(expected).every(([key, expectedValue]) => {
    if (expectedValue === undefined) return true;
    return key === "pieceId"
      ? isRecord(value.piece) && value.piece.id === expectedValue
      : value[key] === expectedValue;
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStringOrNull(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function isCanonicalUuidOrNull(value: unknown) {
  return value === null || isCanonicalPwaUuid(value);
}

function isSizeOrNull(value: unknown) {
  return value === null ||
    (typeof value === "number" && Number.isSafeInteger(value) && value > 0);
}

function isNumberOrNull(value: unknown) {
  return value === null || (typeof value === "number" && Number.isFinite(value));
}

function isTempoBpm(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 40 && value <= 200;
}

function isMeasureMapEntry(value: unknown) {
  return isRecord(value) &&
    typeof value.playIndex === "number" &&
    typeof value.internalMeasure === "number" &&
    isStringOrNull(value.externalMeasure) &&
    typeof value.occurrence === "number" &&
    isNumberOrNull(value.startSeconds) &&
    isNumberOrNull(value.endSeconds) &&
    isNumberOrNull(value.durationSeconds) &&
    typeof value.needsReview === "boolean";
}

function isIsoDateTime(value: unknown) {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

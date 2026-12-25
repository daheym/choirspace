import { isCurrentPieceStatus } from "@/lib/pieces";
import { isOfflinePracticeAssignmentVisible, type OfflineChoirData } from "@/lib/pwa";
import type { OfflinePiecePackageManifest } from "@/lib/offline/types";
import { sessionItem } from "./session";
import { DEFAULT_ASSIGNMENT_RETENTION, isAssignmentWithinRetention } from "./assignment-retention";

/** Older packages lack audience evidence; refresh them online before guided use. */
export function memberPracticeManifest(manifest: OfflinePiecePackageManifest): OfflinePiecePackageManifest | null {
  if (!manifest.guidedPractice) return null;
  const assetIds = new Set(manifest.guidedPractice.assetIds);
  return {
    ...manifest,
    assets: manifest.assets.filter(asset => assetIds.has(asset.assetId)),
    practiceSections: manifest.practiceSections.filter(section => manifest.guidedPractice!.sectionIds.includes(section.id)),
  };
}

/** Call only after the existing partition authorization and asset readiness checks. */
export function offlineSessionCandidates(data: OfflineChoirData, manifests: readonly OfflinePiecePackageManifest[], ensembleId: string, now = Date.now()) {
  const candidates = data.practiceAssignments.filter(item => item.ensembleId === ensembleId &&
    isOfflinePracticeAssignmentVisible(item, now) &&
    isAssignmentWithinRetention(item.dueAt, (item.retentionPolicy ?? DEFAULT_ASSIGNMENT_RETENTION).guided_practice_days, now) && item.description?.trim())
    .map(item => sessionItem("assignment", item.id, item.title));
  for (const savedManifest of manifests) {
    const manifest = memberPracticeManifest(savedManifest);
    if (!manifest) continue;
    if (manifest.ensembleId !== ensembleId || !isCurrentPieceStatus(manifest.piece.status) || !manifest.assets.length) continue;
    const piece = manifest.piece;
    candidates.push(sessionItem("piece", piece.id, piece.title, { pieceId: piece.id }));
    for (const section of manifest.practiceSections) {
      if (section.isStandalone === false) continue;
      if (!manifest.assets.some(asset => asset.assetId === section.audioAssetId || asset.assetId === section.musicXmlAssetId)) continue;
      candidates.push(sessionItem("passage", section.id, section.title, { pieceId: piece.id, practiceSectionId: section.id }));
    }
  }
  return candidates;
}

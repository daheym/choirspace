import "server-only";

import { createHash } from "node:crypto";

import {
  offlinePackageAssetDescriptor,
  type OfflinePieceFile,
} from "@/lib/offline/server-assets";
import { musicXmlPlaybackTempoSettings } from "@/lib/musicxml-playback/tempo";
import type {
  OfflinePackageAssetDescriptor,
  OfflinePiecePackageManifest,
} from "@/lib/offline/types";
import {
  loadPieceMemberData,
  loadVisiblePieceById,
  type PieceFileWithAudience,
  type PiecesReadContext,
} from "@/lib/pieces/read-model";
import {
  audienceVoiceGroupIds,
  isVoiceAudienceVisible,
} from "@/lib/voice-groups";
import { databaseEntryToMeasureMapEntry } from "@/lib/measure-maps-server";
import { canEditSharedAnnotations } from "@/lib/pdf-annotations/authority";
import { filterPieceMemberAudience } from "@/lib/pieces/member-audience";
import { loadVisiblePdfAnnotations } from "@/lib/pdf-annotations/server";
import {
  isMusicXmlPlaybackEligible,
  isMusicXmlScoreFollowingEligible,
} from "@/lib/musicxml-playback/eligibility";
import {
  isCurrentMusicXmlAnalysis,
  musicXmlPlaybackAnalysisFromRelation,
  musicXmlMappingsForCompiler,
} from "@/lib/musicxml-playback/analysis";

export type AuthorizedOfflinePiecePackage = Readonly<{
  availableAssets: readonly OfflinePackageAssetDescriptor[];
  filesById: ReadonlyMap<string, OfflinePieceFile>;
  manifest: OfflinePiecePackageManifest;
}>;

export async function loadAuthorizedOfflinePiecePackage(
  context: PiecesReadContext,
  pieceId: string,
): Promise<AuthorizedOfflinePiecePackage | null> {
  if (context.choirContext.role === "guest") return null;

  const piece = await loadVisiblePieceById(context, pieceId);
  if (!piece) return null;
  const data = await loadPieceMemberData(context, piece, {
    includeAssetUrls: false,
  });
  if (!data) return null;

  return buildAuthorizedOfflinePiecePackage(context, piece, data);
}

export async function buildAuthorizedOfflinePiecePackage(
  context: PiecesReadContext,
  piece: PieceFileWithPiece,
  data: NonNullable<Awaited<ReturnType<typeof loadPieceMemberData>>>,
): Promise<AuthorizedOfflinePiecePackage> {
  const filesById = new Map<string, OfflinePieceFile>();
  for (const file of data.signedFiles) filesById.set(file.id, file);
  for (const file of data.voiceMixer.sourceFiles) filesById.set(file.id, file);
  const files = [...filesById.values()];
  const selectedIds = new Set<string>();
  const groupIdByAssetId = new Map<string, string>();

  for (const file of data.signedFiles) {
    if (
      file.file_type === "pdf" ||
      (file.file_type === "musicxml" && file.is_sheet_music) ||
      isDefaultTraditionalPlayback(file, context.memberVoiceGroupId)
    ) {
      selectedIds.add(file.id);
    }
  }
  for (const section of data.sections) {
    if (section.audio_file_id) selectedIds.add(section.audio_file_id);
    if (section.musicxml_file_id) selectedIds.add(section.musicxml_file_id);
  }

  const defaultMixerSet = data.voiceMixer.sets[0];
  if (defaultMixerSet) {
    for (const track of defaultMixerSet.tracks) {
      selectedIds.add(track.pieceFileId);
      groupIdByAssetId.set(track.pieceFileId, defaultMixerSet.id);
    }
  }

  const availableAssets = files.map((file) =>
    offlinePackageAssetDescriptor({
      downloadUrl: offlineAssetUrl(context, piece.id, file.id),
      ensembleId: context.ensembleId,
      file,
      logicalGroupId: groupIdByAssetId.get(file.id) ?? null,
      choirContext: context.choirContext,
    })
  );
  const assets = availableAssets
    .filter((asset) => selectedIds.has(asset.assetId))
    .sort(
      (a, b) =>
        a.title.localeCompare(b.title) ||
        a.assetId.localeCompare(b.assetId),
    )
    ;
  const annotations = await loadVisiblePdfAnnotations(
    context,
    assets
      .filter((asset) => asset.assetType === "pdf")
      .map((asset) => asset.assetId),
  );
  const isAdmin =
    context.choirContext.role === "owner" ||
    context.choirContext.role === "admin";
  const musicXmlPlaybackAssetIds = data.signedFiles
    .filter(
      (file) => {
        const analysis = musicXmlPlaybackAnalysisFromRelation(
          file.musicxml_playback_analyses,
        );
        return file.file_type === "musicxml" &&
        selectedIds.has(file.id) &&
        isCurrentMusicXmlAnalysis(analysis, file.storage_path) &&
        analysis?.playable === true &&
        isMusicXmlPlaybackEligible({
          isAdmin,
          isMusicXmlPlayback: file.is_musicxml_playback,
          organizationId: context.choirContext.organizationId,
          userId: context.choirContext.userId,
        });
      },
    )
    .map((file) => file.id);
  const musicXmlPlaybackMappings = Object.fromEntries(
    data.signedFiles
      .filter((file) => musicXmlPlaybackAssetIds.includes(file.id))
      .map((file) => [
        file.id,
        musicXmlMappingsForCompiler(
          file.musicxml_part_mappings,
          file.storage_path,
        ),
      ]),
  );

  const memberData = filterPieceMemberAudience(data, context);
  // Mixer stems are shared ensemble material; keep the complete musical mix.
  const memberAssetIds = new Set([
    ...memberData.signedFiles.map(file => file.id),
    ...(defaultMixerSet?.tracks.map(track => track.pieceFileId) ?? []),
  ]);
  const manifestWithoutEntitlementFingerprint = {
      canEditSharedAnnotations: canEditSharedAnnotations(context.choirContext.role),
      annotations,
      assets,
      ensembleId: context.ensembleId,
      generatedAt: new Date().toISOString(),
      guidedPractice: {
        assetIds: assets.filter(asset => memberAssetIds.has(asset.assetId)).map(asset => asset.assetId),
        sectionIds: memberData.sections.map(section => section.id),
      },
      measureMaps: data.maps
        .filter((map) => selectedIds.has(map.audio_file_id))
        .map((map) => ({
          audioAssetId: map.audio_file_id,
          entries: map.measure_time_map_entries
            .toSorted((a, b) => a.play_index - b.play_index)
            .map(databaseEntryToMeasureMapEntry),
          loopEndTrimMs: map.loop_end_trim_ms,
        })),
      memberVoiceGroupId: context.memberVoiceGroupId,
      membershipId: context.choirContext.membershipId,
      mixerSets: defaultMixerSet
        ? [{
            assetIds: defaultMixerSet.tracks.map((track) => track.pieceFileId),
            id: defaultMixerSet.id,
            mapEntries: defaultMixerSet.mapEntries,
            measureMapId: defaultMixerSet.measureMapId,
            name: defaultMixerSet.name,
            tracks: defaultMixerSet.tracks.map((track) => ({
              assetId: track.pieceFileId,
              durationSeconds: track.durationSeconds,
              id: track.id,
              label: track.label,
              role: track.role,
              voiceGroupId: track.voiceGroupId,
              voiceGroupLabel: track.voiceGroupLabel,
            })),
          }]
        : [],
      musicXmlPlaybackAssetIds,
      musicXmlPlaybackTempoSettings: Object.fromEntries(data.signedFiles
        .filter(file => musicXmlPlaybackAssetIds.includes(file.id))
        .map(file => [file.id, musicXmlPlaybackTempoSettings(file)])),
      musicXmlPlaybackMappings,
      musicXmlScoreFollowingEnabled: isMusicXmlScoreFollowingEligible({
        isAdmin,
      }),
      musicXmlScoreFollowingAssetIds: data.signedFiles
        .filter((file) => file.is_musicxml_score_following && musicXmlPlaybackAssetIds.includes(file.id))
        .map((file) => file.id),
      organizationId: context.choirContext.organizationId,
      packageVersion: 1,
      piece: {
        composer: piece.composer,
        id: piece.id,
        practiceNote: piece.practice_note,
        slug: piece.slug,
        status: piece.status,
        title: piece.title,
      },
      practiceSections: data.sections.map((section) => ({
        isStandalone: section.is_standalone !== false,
        audioAssetId: section.audio_file_id,
        audioEndSeconds: section.audio_end_seconds,
        audioStartSeconds: section.audio_start_seconds,
        defaultTempoPercent: section.default_tempo_percent,
        description: section.description,
        endMeasure: section.end_measure,
        id: section.id,
        musicXmlAssetId: section.musicxml_file_id,
        musicXmlDefaultTempoBpm: section.musicxml_default_tempo_bpm,
        startMeasure: section.start_measure,
        title: section.title,
      })),
      userId: context.choirContext.userId,
    } satisfies Omit<OfflinePiecePackageManifest, "entitlementFingerprint">;

  const entitlementFingerprint = createHash("sha256")
    .update("choirspace-offline-piece-entitlement-v1\0")
    .update(JSON.stringify({
      ...manifestWithoutEntitlementFingerprint,
      generatedAt: null,
    }))
    .digest("hex");

  return {
    availableAssets,
    filesById,
    manifest: {
      ...manifestWithoutEntitlementFingerprint,
      entitlementFingerprint: `sha256:${entitlementFingerprint}`,
    },
  };
}

type PieceFileWithPiece = Parameters<typeof loadPieceMemberData>[1];

function isDefaultTraditionalPlayback(
  file: PieceFileWithAudience,
  memberVoiceGroupId: string | null,
) {
  const isPlayback = file.file_type === "audio" ||
    (file.file_type === "musicxml" && file.is_musicxml_playback);
  return isPlayback && isVoiceAudienceVisible({
    audienceScope: file.audience_scope,
    isAdmin: false,
    memberVoiceGroupId,
    selectedVoiceGroupIds: audienceVoiceGroupIds(file),
  });
}

function offlineAssetUrl(
  context: PiecesReadContext,
  pieceId: string,
  assetId: string,
) {
  return `/api/o/${context.choirContext.organizationId}/e/${context.ensembleId}/pieces/${pieceId}/offline-assets/${assetId}`;
}

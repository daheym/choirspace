import "server-only";
import { assignmentCompletions } from "@/lib/practice/completions";
import { loadAssignmentRetentionPolicy } from "@/lib/practice/assignment-retention-store";
import { filterRetainedAssignments } from "@/lib/practice/assignment-retention";
import { requirePieceFileRead } from "@/lib/pieces/file-read";
import { MEMBER_PIECE_FILES_SELECT } from "@/lib/pieces/file-selects";

import { withSignedUrls } from "@/lib/files";
import {
  withPieceReferenceRecordingSignedUrls,
} from "@/lib/piece-reference-recordings";
import {
  RECORDING_RELATIONS_SELECT,
  type RecordingWithRelations,
  withRecordingSignedUrls,
} from "@/lib/recordings";
import type { OrganizationRouteContext } from "@/lib/access/organization-route-context";
import type {
  Piece,
  PieceFile,
  MusicXmlPartMappingRow,
  MusicXmlPlaybackAnalysis,
  PlaybackSet,
  PracticeAssignment,
  UserResourceActivity,
} from "@/types/database";
import type { VoiceGroupAudienceLink } from "@/lib/voice-groups";
import { isMemberPieceAvailableInEnsemble } from "@/lib/pieces";
import {
  filterVisiblePracticeSections,
  type ContextualPracticeSection,
} from "@/lib/practice-section-visibility";
import {
  loadActiveMeasureMapsForPiece,
  type MemberMeasureTimeMap,
} from "@/lib/measure-maps-server";
import { loadVoiceMixerAvailability } from "@/lib/voice-mixer/server";

export type PiecesReadContext = Pick<
  OrganizationRouteContext,
  "supabase" | "choirContext"
> &
  Readonly<{
    ensembleId: string;
    memberVoiceGroupId: string | null;
  }>;

export type MeasureTimeMapWithEntries = MemberMeasureTimeMap;

export type PieceAssignment = PracticeAssignment & {
  practice_assignment_voice_groups?: VoiceGroupAudienceLink[];
};

export type PieceFileWithAudience = PieceFile & {
  playbackSetId?: string | null;
  musicxml_part_mappings?: MusicXmlPartMappingRow[];
  musicxml_playback_analyses?: MusicXmlPlaybackAnalysis | MusicXmlPlaybackAnalysis[] | null;
  voice_group_audience_links?: VoiceGroupAudienceLink[];
};

type EnsemblePieceFileAudienceRow = Readonly<{
  audience_scope: "all" | "selected";
  ensemble_id: string;
  voice_group_audience_links?: VoiceGroupAudienceLink[];
}>;

type PieceFileWithEnsembleAudiences = PieceFile & {
  ensemble_piece_file_audiences?: EnsemblePieceFileAudienceRow[];
  playbackSetId?: string | null;
  musicxml_part_mappings?: MusicXmlPartMappingRow[];
  musicxml_playback_analyses?: MusicXmlPlaybackAnalysis | MusicXmlPlaybackAnalysis[] | null;
  playback_tracks?: { playback_sets: Pick<PlaybackSet, "id" | "mode" | "measure_map_id"> | null }[];
};

export type PracticeSectionWithAudience = ContextualPracticeSection;

export async function loadPiecesOverviewData(context: PiecesReadContext) {
  const { supabase, choirContext } = context;

  let piecesQuery = supabase
    .from("pieces")
    .select(
      "*, piece_files(file_type, is_sheet_music, is_musicxml_playback), ensemble_pieces(ensemble_id, status, sort_order)",
    )
    .eq("is_visible", true);
  piecesQuery = piecesQuery
    .eq("ensemble_pieces.ensemble_id", context.ensembleId)
    .not("ensemble_pieces", "is", null);

  const [{ data: pieces }, { data: activity }, { data: assignments }, { data: completion, error: completionError }, retentionPolicy] =
    await Promise.all([
      piecesQuery
        .order("title", { ascending: true })
        .order("id", { ascending: true }),
      supabase
        .from("user_piece_activity")
        .select("*")
        .eq("user_id", choirContext.userId),
      supabase
        .from("practice_assignments")
        .select("id, piece_id, due_at")
        .eq("ensemble_id", context.ensembleId)
        .eq("is_active", true)
        .not("piece_id", "is", null),
      assignmentCompletions(supabase, context.ensembleId, choirContext.userId),
      loadAssignmentRetentionPolicy(context),
    ]);

  if (completionError) throw completionError;
  return {
    activity,
    assignments: filterRetainedAssignments(assignments ?? [], completion ?? [], retentionPolicy),
    pieces: (pieces ?? []).filter((piece) =>
      isMemberPieceAvailableInEnsemble(
        piece.status,
        (piece.ensemble_pieces ?? []).map((association) => association.status),
      ),
    ),
  };
}

export async function loadVisiblePiece(
  context: PiecesReadContext,
  pieceSlug: string,
) {
  return loadVisiblePieceBy(context, "slug", pieceSlug);
}

export async function loadVisiblePieceById(
  context: PiecesReadContext,
  pieceId: string,
) {
  return loadVisiblePieceBy(context, "id", pieceId);
}

async function loadVisiblePieceBy(
  context: PiecesReadContext,
  column: "id" | "slug",
  value: string,
) {
  let pieceQuery = context.supabase
    .from("pieces")
    .select("*, ensemble_pieces(ensemble_id, status)")
    .eq(column, value)
    .eq("is_visible", true);
  pieceQuery = pieceQuery
    .eq("ensemble_pieces.ensemble_id", context.ensembleId)
    .not("ensemble_pieces", "is", null);
  const { data: piece } = await pieceQuery.maybeSingle();

  return piece &&
    isMemberPieceAvailableInEnsemble(
      piece.status,
      (piece.ensemble_pieces ?? []).map((association) => association.status),
    )
    ? piece
    : null;
}

export async function loadPieceMemberData(
  context: PiecesReadContext,
  piece: Piece,
  {
    includeAssetUrls = true,
    includeCompletion = false,
    includeRecordingUrls = includeAssetUrls,
  }: {
    includeAssetUrls?: boolean;
    includeCompletion?: boolean;
    includeRecordingUrls?: boolean;
  } = {},
) {
  const { supabase, choirContext } = context;
  const organizationId = choirContext.organizationId;

  const filesQuery = supabase
    .from("piece_files")
    .select(
      MEMBER_PIECE_FILES_SELECT,
    )
    .eq("ensemble_piece_file_audiences.ensemble_id", context.ensembleId)
    .eq("playback_tracks.ensemble_id", context.ensembleId)
    .eq("piece_id", piece.id)
    .order("sort_order", { ascending: true })
    .order("title", { ascending: true })
    .order("id", { ascending: true });

  // Start this authorized read alongside the other piece queries. The same
  // promise is consumed by the piece model and by the mixer, so reuse does not
  // introduce a measure-map-first waterfall.
  const activeMeasureMapsRead = loadActiveMeasureMapsForPiece(
    supabase,
    organizationId,
    piece.id,
  );

  const [
    filesResult,
    { data: sections },
    measureMapsRead,
    { data: recordings },
    { data: referenceRecordings },
    { data: assignments },
    { data: resourceActivity, error: completionError },
    retentionPolicy,
    voiceMixer,
  ] = await Promise.all([
    filesQuery,
    supabase
      .from("practice_sections")
      .select("*, ensemble_practice_section_audiences:ensemble_practice_section_audiences!ensemble_practice_section_audiences_section_fkey(ensemble_id, audience_scope, is_active, voice_group_audience_links:ensemble_practice_section_voice_groups!ensemble_practice_section_voice_groups_audience_fkey(voice_group_id))")
      .eq("piece_id", piece.id)
      .eq("is_active", true)
      .eq("ensemble_practice_section_audiences.ensemble_id", context.ensembleId)
      .eq("ensemble_practice_section_audiences.is_active", true)
      .order("start_measure", { ascending: true, nullsFirst: false })
      .order("title", { ascending: true })
      .order("created_at", { ascending: true })
      .order("id", { ascending: true }),
    activeMeasureMapsRead,
    supabase
      .from("recordings")
      .select(RECORDING_RELATIONS_SELECT)
      .eq("piece_id", piece.id)
      .eq("is_published", true)
      .order("recording_date", { ascending: false, nullsFirst: false })
      .order("title", { ascending: true })
      .order("created_at", { ascending: false })
      .order("id", { ascending: true }),
    supabase
      .from("piece_reference_recordings")
      .select("*")
      .eq("piece_id", piece.id)
      .eq("is_published", true)
      .order("sort_order", { ascending: true })
      .order("title", { ascending: true })
      .order("id", { ascending: true }),
    supabase
      .from("practice_assignments")
      .select(
        "*, practice_assignment_voice_groups:practice_assignment_voice_groups!practice_assignment_voice_groups_ensemble_assignment_fkey(ensemble_id, voice_group_id, voice_groups:voice_groups!practice_assignment_voice_groups_ensemble_voice_group_fkey(id, ensemble_id, name, short_name, sort_order, is_active))",
      )
      .eq("ensemble_id", context.ensembleId)
      .eq(
        "practice_assignment_voice_groups.ensemble_id",
        context.ensembleId,
      )
      .eq(
        "practice_assignment_voice_groups.voice_groups.ensemble_id",
        context.ensembleId,
      )
      .eq("piece_id", piece.id)
      .eq("is_active", true)
      .order("due_at", { ascending: true, nullsFirst: false })
      .order("created_at", { ascending: true })
      .order("title", { ascending: true })
      .order("id", { ascending: true }),
    assignmentCompletions(supabase, context.ensembleId, choirContext.userId),
    loadAssignmentRetentionPolicy(context),
    loadVoiceMixerAvailability(context, piece, {
      includeSignedUrls: includeAssetUrls,
      preloadedMeasureMaps: activeMeasureMapsRead,
    }),
  ]);

  requirePieceFileRead(filesResult, "member_piece_files");
  if (completionError) throw completionError;
  const files = filesResult.data;
  const sharedMapByFile = new Map((files ?? []).map(file => [file.id, (file as unknown as PieceFileWithEnsembleAudiences).playback_tracks?.[0]?.playback_sets?.measure_map_id]));
  const playbackSetByFile = new Map((files ?? []).map(file => [file.id, (file as unknown as PieceFileWithEnsembleAudiences).playback_tracks?.[0]?.playback_sets?.id]));
  const effectiveFiles = applyExactEnsembleFileAudiences(
    // Ensemble access also covers mixer stems. Classify by the stored mode,
    // independently of whether the mixer can currently load or sign its tracks.
    ((files ?? []) as PieceFileWithEnsembleAudiences[]).filter(
      (file) => !file.playback_tracks?.some(
        (track) => track.playback_sets?.mode === "mixer_ready",
      ),
    ),
    context.ensembleId,
  );
  const [signedFiles, signedReferenceRecordings, signedRecordings] =
    await Promise.all([
      includeRecordingUrls
        ? withSignedUrls(supabase, effectiveFiles, choirContext)
        : Promise.resolve(
            effectiveFiles.map((file) => ({ ...file, signedUrl: null })),
          ),
      includeRecordingUrls
        ? withPieceReferenceRecordingSignedUrls(
            supabase,
            referenceRecordings ?? [],
            choirContext,
          )
        : Promise.resolve(
            (referenceRecordings ?? []).map((recording) => ({
              ...recording,
              signedUrl: null,
            })),
          ),
      includeRecordingUrls
        ? withRecordingSignedUrls(
            supabase,
            (recordings ?? []) as RecordingWithRelations[],
            choirContext,
          )
        : Promise.resolve(
            ((recordings ?? []) as RecordingWithRelations[]).map(
              (recording) => ({ ...recording, signedUrl: null }),
            ),
          ),
    ]);

  return {
    assignments: filterRetainedAssignments(assignments ?? [], resourceActivity ?? [], retentionPolicy) as unknown as PieceAssignment[],
    maps: [...(measureMapsRead.maps ?? []).filter(map => {
      const sharedId = sharedMapByFile.get(map.audio_file_id);
      return !sharedId || sharedId === map.id;
    }), ...effectiveFiles.flatMap(file => {
      const sharedId = sharedMapByFile.get(file.id);
      const shared = sharedId ? measureMapsRead.maps?.find(map => map.id === sharedId) : undefined;
      return shared && shared.audio_file_id !== file.id ? [{ ...shared, audio_file_id: file.id }] : [];
    })],
    resourceActivity: (includeCompletion ? resourceActivity ?? [] : []) as Pick<
      UserResourceActivity,
      "resource_id" | "completed_at"
    >[],
    sections: filterVisiblePracticeSections(
      (sections ?? []) as PracticeSectionWithAudience[],
      {
        ensembleId: context.ensembleId,
        memberVoiceGroupId: context.memberVoiceGroupId,
        role: choirContext.role,
      },
    ),
    signedFiles: signedFiles.map(file => ({ ...file, playbackSetId: playbackSetByFile.get(file.id) ?? null })),
    signedRecordings,
    signedReferenceRecordings,
    voiceMixer,
  };
}

function applyExactEnsembleFileAudiences(
  files: PieceFileWithEnsembleAudiences[],
  ensembleId: string,
): PieceFileWithAudience[] {
  return files.flatMap((file) => {
    const audience = file.ensemble_piece_file_audiences?.find(
      (candidate) => candidate.ensemble_id === ensembleId,
    );
    if (!audience) return [];

    return [
      {
        ...file,
        audience_scope: audience.audience_scope,
        voice_group_audience_links:
          audience.voice_group_audience_links ?? [],
      },
    ];
  });
}

export async function loadGuestPieceData(
  context: PiecesReadContext,
  piece: Piece,
) {
  const { supabase, choirContext } = context;

  if (
    choirContext.role !== "guest" ||
    !choirContext.guestCanViewSheetMusic
  ) {
    return null;
  }

  const { data: concertLinks } = await supabase
    .from("project_pieces")
    .select("project_id, projects!inner(id, title, is_published)")
    .eq("piece_id", piece.id)
    .eq("projects.is_published", true)
    .limit(1);

  if (!concertLinks || concertLinks.length === 0) {
    return null;
  }

  const [filesResult, { data: recordings }] = await Promise.all([
    supabase
      .from("piece_files")
      .select("*, ensemble_piece_file_audiences!inner(ensemble_id)")
      .eq("ensemble_piece_file_audiences.ensemble_id", context.ensembleId)
      .eq("piece_id", piece.id)
      .eq("file_type", "pdf")
      .order("sort_order", { ascending: true })
      .order("title", { ascending: true })
      .order("id", { ascending: true }),
    supabase
      .from("recordings")
      .select(RECORDING_RELATIONS_SELECT)
      .eq("piece_id", piece.id)
      .eq("is_published", true)
      .order("recording_date", { ascending: false, nullsFirst: false })
      .order("title", { ascending: true })
      .order("created_at", { ascending: false })
      .order("id", { ascending: true }),
  ]);

  requirePieceFileRead(filesResult, "guest_piece_files");
  const files = filesResult.data;
  const [signedFiles, signedRecordings] = await Promise.all([
    withSignedUrls(supabase, files ?? [], choirContext),
    withRecordingSignedUrls(
      supabase,
      (recordings ?? []) as RecordingWithRelations[],
      choirContext,
    ),
  ]);

  return { signedFiles, signedRecordings };
}

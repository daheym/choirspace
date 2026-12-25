import "server-only";
import { loadPracticeTaskOptions } from "@/lib/practice/task-options";
import { emptyTaskRange, type PracticeTaskPlaybackOptions } from "@/lib/practice/task";

import {
  loadRehearsalAttendanceModel,
  type RehearsalAttendanceModel,
} from "@/lib/rehearsal-attendance-server";
import { hasCalendarPeriodEnded } from "@/lib/calendar-period";
import type { MeasureMapEntry } from "@/lib/measure-maps";
import type { RehearsalWrapUpDraft } from "@/lib/rehearsal-wrap-up-core";
import type { EnsembleRouteContext } from "@/lib/access/ensemble-route-context";
import type {
  Piece,
  PracticeAssignment,
  PracticeSection,
  Rehearsal,
  VoiceGroup,
} from "@/types/database";

type RehearsalPiece = Readonly<{
  worked_on_note: string | null;
  actually_rehearsed: boolean | null;
  piece_id: string | null;
  planned: boolean | null;
  sort_order: number | null;
}>;

type WrapUpSectionLink = Readonly<{
  ensemble_id: string;
  sort_order: number | null;
  target_voice_group_id: string | null;
  practice_sections:
    | (PracticeSection & {
        pieces: Pick<Piece, "id" | "title"> | null;
      })
    | null;
}>;

type WrapUpRehearsal = Rehearsal &
  Readonly<{
    rehearsal_pieces?: RehearsalPiece[];
    rehearsal_practice_sections?: WrapUpSectionLink[];
  }>;

type WrapUpAssignment = PracticeAssignment &
  Readonly<{
    task_section?: PracticeSection | null;
    practice_assignment_voice_groups?: Array<{
      voice_group_id: string;
    }>;
  }>;

export type RehearsalWrapUpPiece = Pick<
  Piece,
  "composer" | "id" | "status" | "title"
>;

export type RehearsalWrapUpAudioFile = Readonly<{
  id: string;
  pieceId: string;
  title: string;
}>;

export type RehearsalWrapUpMeasureMap = Readonly<{
  audioFileId: string;
  entries: readonly MeasureMapEntry[];
}>;

export type RehearsalWrapUpModel = Readonly<{
  attendanceModel: Pick<RehearsalAttendanceModel, "candidates" | "formerParticipants">;
  audioFiles: readonly RehearsalWrapUpAudioFile[];
  canPublish: boolean;
  playbackOptions: PracticeTaskPlaybackOptions;
  ensemble: Readonly<{ id: string; name: string }>;
  revision: { rehearsal: string; tasks: Record<string, string | null> };
  initialDraft: RehearsalWrapUpDraft;
  measureMaps: readonly RehearsalWrapUpMeasureMap[];
  nextRehearsal: Pick<Rehearsal, "id" | "starts_at" | "type"> | null;
  organizationId: string;
  pieces: readonly RehearsalWrapUpPiece[];
  rehearsal: Pick<
    Rehearsal,
    | "archive_summary"
    | "archived_at"
    | "ends_at"
    | "id"
    | "location"
    | "starts_at"
    | "type"
  >;
  voiceGroups: readonly Pick<VoiceGroup, "id" | "name" | "short_name">[];
}>;

export async function loadRehearsalWrapUp(
  context: EnsembleRouteContext,
  rehearsalId: string,
): Promise<RehearsalWrapUpModel | null> {
  const { ensembleId, organizationId } = context;
  const { supabase } = context.organizationContext;
  const rehearsalResult = await supabase
    .from("rehearsals")
    .select(
      "*, rehearsal_pieces(piece_id, planned, actually_rehearsed, sort_order, worked_on_note), rehearsal_practice_sections:rehearsal_practice_sections!rehearsal_practice_sections_exact_rehearsal_fkey(ensemble_id, target_voice_group_id, sort_order, practice_sections!rehearsal_practice_sections_organization_section_fkey(*, pieces!practice_sections_organization_piece_fkey(id, title)))",
    )
    .eq("ensemble_id", ensembleId)
    .eq("id", rehearsalId)
    .maybeSingle();

  if (rehearsalResult.error) throw new Error(rehearsalResult.error.message);
  const rehearsal = rehearsalResult.data as WrapUpRehearsal | null;
  if (
    !rehearsal ||
    rehearsal.ensemble_id !== ensembleId
  ) {
    return null;
  }

  const [
    repertoireResult,
    assignmentsResult,
    voiceGroupsResult,
    nextRehearsalResult,
    attendanceModel,
    privateNotesResult,
  ] = await Promise.all([
    supabase
      .from("ensemble_pieces")
      .select("piece_id, pieces!inner(id, title, composer, status)")
      .eq("ensemble_id", ensembleId)
      .order("sort_order")
      .order("piece_id"),
    supabase
      .from("practice_assignments")
      .select(
        "*, task_section:practice_sections!practice_assignments_organization_piece_section_fkey(*), practice_assignment_voice_groups:practice_assignment_voice_groups!practice_assignment_voice_groups_ensemble_assignment_fkey(voice_group_id)",
      )
      .eq("ensemble_id", ensembleId)
      .eq("source_rehearsal_id", rehearsal.id)
      .order("sort_order")
      .order("created_at")
      .order("id"),
    supabase
      .from("voice_groups")
      .select("id, name, short_name")
      .eq("ensemble_id", ensembleId)
      .eq("is_active", true)
      .order("sort_order")
      .order("name"),
    supabase
      .from("rehearsals")
      .select("id, starts_at, type")
      .eq("ensemble_id", ensembleId)
      .eq("is_cancelled", false)
      .gt("starts_at", rehearsal.starts_at)
      .order("starts_at")
      .limit(1)
      .maybeSingle(),
    loadRehearsalAttendanceModel(
      supabase,
      ensembleId,
      rehearsal.id,
    ),
    supabase.from("rehearsal_private_notes").select("notes").eq("ensemble_id", ensembleId)
      .eq("rehearsal_id", rehearsal.id).maybeSingle(),
  ]);

  for (const result of [
    repertoireResult,
    assignmentsResult,
    voiceGroupsResult,
    nextRehearsalResult,
    privateNotesResult,
  ]) {
    if (result.error) throw new Error(result.error.message);
  }

  const playbackOptions = await loadPracticeTaskOptions(context);
  const pieces = (repertoireResult.data ?? []).flatMap((association) =>
    association.pieces ? [association.pieces as RehearsalWrapUpPiece] : [],
  );
  const pieceIds = pieces.map((piece) => piece.id);
  const [audioFilesResult, measureMapsResult] =
    pieceIds.length > 0
      ? await Promise.all([
          supabase
            .from("piece_files")
            .select("id, piece_id, title")
            .eq("file_type", "audio")
            .in("piece_id", pieceIds)
            .order("sort_order")
            .order("title"),
          supabase
            .from("measure_time_maps")
            .select(
              "audio_file_id, measure_time_map_entries!measure_time_map_entries_organization_map_fkey(id, map_id, play_index, internal_measure, external_measure, occurrence, start_seconds, end_seconds, duration_seconds, needs_review)",
            )
            .eq("is_active", true)
            .in("piece_id", pieceIds),
        ])
      : [
          { data: [], error: null },
          { data: [], error: null },
        ];

  if (audioFilesResult.error) throw new Error(audioFilesResult.error.message);
  if (measureMapsResult.error) throw new Error(measureMapsResult.error.message);

  const pieceLinks = rehearsal.rehearsal_pieces ?? [];
  const hasActuallyRehearsedPieces = pieceLinks.some(
    (link) => link.actually_rehearsed,
  );
  const selectedPieceIds = pieceLinks
    .filter((link) =>
      rehearsal.archived_at || hasActuallyRehearsedPieces
        ? link.actually_rehearsed
        : link.planned !== false,
    )
    .toSorted((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
    .flatMap((link) => (link.piece_id ? [link.piece_id] : []));
  const assignments = (assignmentsResult.data ?? []) as WrapUpAssignment[];
  const sections = (rehearsal.rehearsal_practice_sections ?? [])
    .filter(
      (link) =>
        link.ensemble_id === ensembleId && link.practice_sections !== null,
    )
    .toSorted((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));

  return Object.freeze({
    attendanceModel: {
      candidates: attendanceModel.candidates,
      formerParticipants: attendanceModel.formerParticipants,
    },
    audioFiles: Object.freeze(
      (audioFilesResult.data ?? []).flatMap((file) =>
        file.piece_id
          ? [{ id: file.id, pieceId: file.piece_id, title: file.title }]
          : [],
      ),
    ),
    canPublish: hasCalendarPeriodEnded(rehearsal.starts_at, rehearsal.ends_at),
    ensemble: Object.freeze({
      id: context.ensemble.id,
      name: context.ensemble.name,
    }),
    playbackOptions,
    revision: {
      rehearsal: rehearsal.updated_at,
      tasks: Object.fromEntries(assignments.map(task => [task.id, task.updated_at])),
    },
    initialDraft: Object.freeze({
      workedOnNotes: rehearsal.worked_on_notes ?? "",
      privateNotes: privateNotesResult.data?.notes ?? "",
      correctionNotes: rehearsal.correction_notes ?? "",
      homeworkNotes: rehearsal.homework_notes ?? "",
      pieceNotes: Object.fromEntries(
        pieceLinks
          .filter(
            (link) => link.piece_id && selectedPieceIds.includes(link.piece_id),
          )
          .map((link) => [link.piece_id!, link.worked_on_note ?? ""]),
      ),
      attendance: attendanceModel.candidates.map((candidate) => ({
        userId: candidate.userId,
        attended: candidate.attendance?.attended ?? null,
        note: candidate.attendance?.note ?? "",
      })),
      assignments: Object.freeze(
        assignments.map((assignment) => ({
          description: assignment.description ?? "",
          dueAt: assignment.due_at ?? "",
          id: assignment.id,
          pieceId: assignment.piece_id ?? "",
          targetRehearsalId: assignment.rehearsal_id ?? "",
          taskRange: assignment.task_section ? {
            ...emptyTaskRange,
            rangeMode: assignment.task_section.created_for_assignment_id === assignment.id ? "new" as const : "existing" as const,
            practiceSectionId: assignment.task_section.id,
            startMeasure: assignment.task_section.start_measure, endMeasure: assignment.task_section.end_measure,
            playbackTarget: assignment.task_section.playback_set_id ? `set:${assignment.task_section.playback_set_id}` : assignment.task_section.audio_file_id ? `audio:${assignment.task_section.audio_file_id}` : "",
            defaultTempoPercent: assignment.task_section.default_tempo_percent ?? 100,
            publishPassage: assignment.task_section.is_standalone !== false,
          } : { ...emptyTaskRange },
          title: assignment.title,
          audienceScope: assignment.audience_scope,
          voiceGroupIds: (assignment.practice_assignment_voice_groups ?? [])
            .map((link) => link.voice_group_id),
        })),
      ),
      pieceIds: Object.freeze(selectedPieceIds),
      sections: Object.freeze(
        sections.flatMap((link) => {
          const section = link.practice_sections;
          return section
            ? [
                {
                  audioEndSeconds: section.audio_end_seconds,
                  audioFileId: section.audio_file_id ?? "",
                  audioStartSeconds: section.audio_start_seconds,
                  description: section.description ?? "",
                  endMeasure: section.end_measure,
                  id: section.id,
                  pieceId: section.piece_id ?? "",
                  startMeasure: section.start_measure,
                  title: section.title,
                  voiceGroupId: link.target_voice_group_id ?? "",
                },
              ]
            : [];
        }),
      ),
      summary: rehearsal.archive_summary ?? "",
    }),
    measureMaps: Object.freeze(
      (measureMapsResult.data ?? []).map((map) => ({
        audioFileId: map.audio_file_id,
        entries: Object.freeze(
          (map.measure_time_map_entries ?? []).map((entry) => ({
            durationSeconds: entry.duration_seconds,
            endSeconds: entry.end_seconds,
            externalMeasure: entry.external_measure,
            id: entry.id,
            internalMeasure: entry.internal_measure,
            mapId: entry.map_id,
            needsReview: entry.needs_review,
            occurrence: entry.occurrence,
            playIndex: entry.play_index,
            startSeconds: entry.start_seconds,
          })),
        ),
      })),
    ),
    nextRehearsal: nextRehearsalResult.data,
    organizationId,
    pieces: Object.freeze(pieces),
    rehearsal: Object.freeze({
      archive_summary: rehearsal.archive_summary,
      archived_at: rehearsal.archived_at,
      ends_at: rehearsal.ends_at,
      id: rehearsal.id,
      location: rehearsal.location,
      starts_at: rehearsal.starts_at,
      type: rehearsal.type,
    }),
    voiceGroups: Object.freeze(voiceGroupsResult.data ?? []),
  });
}

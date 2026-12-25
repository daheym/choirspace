import "server-only";
import { assignmentCompletions } from "@/lib/practice/completions";
import { requirePieceFileRead } from "@/lib/pieces/file-read";
import { ADMIN_PIECE_FILES_SELECT } from "@/lib/pieces/file-selects";

import type { PlaybackFileMetadata } from "@/lib/playback-import";
import { withSignedUrls } from "@/lib/files";
import {
  withPieceReferenceRecordingSignedUrls,
  type PieceReferenceRecordingWithUrl,
} from "@/lib/piece-reference-recordings";
import {
  RECORDING_RELATIONS_SELECT,
  type RecordingWithRelations,
  type RecordingWithUrl,
  withRecordingSignedUrls,
} from "@/lib/recordings";
import type { AdminRouteContext } from "@/lib/access/admin-route-context";
import type { EnsembleRouteContext } from "@/lib/access/ensemble-route-context";
import type {
  LearningResource,
  MeasureTimeMap,
  MeasureTimeMapEntry,
  MusicXmlPartMappingRow,
  MusicXmlPlaybackAnalysis,
  Piece,
  PieceFile,
  PracticeAssignment,
  PracticeSection,
} from "@/types/database";
import {
  requireValidatedAdminReadContext,
  throwIfReadFailed,
} from "@/lib/admin/read-context";

type AuthenticatedClient = AdminRouteContext["supabase"];

type ProjectLink = Readonly<{
  piece_id: string;
  projects: Readonly<{
    id: string;

    title: string;
  }> | null;
}>;

type EnsembleVoiceGroupAudienceLink = Readonly<{
  ensemble_id: string | null;

  voice_group_id: string;
  voice_groups: Readonly<{
    id: string;
    ensemble_id: string | null;

    name: string;
    short_name: string;
    sort_order: number;
    is_active: boolean;
  }> | null;
}>;

type CanonicalPieceFileAudience = Readonly<{
  audience_scope: "all" | "selected";
  ensemble_id: string;

  voice_group_audience_links?: EnsembleVoiceGroupAudienceLink[];
}>;

type AdminPieceFile = PieceFile & PlaybackFileMetadata & {
  ensemble_piece_file_audiences?: CanonicalPieceFileAudience[];
  musicxml_part_mappings?: MusicXmlPartMappingRow[];
  musicxml_playback_analyses?: MusicXmlPlaybackAnalysis | MusicXmlPlaybackAnalysis[] | null;
  signedUrl: string | null;
};

type CanonicalPracticeSectionAudience = Readonly<{
  audience_scope: "all" | "selected";
  ensemble_id: string;

  voice_group_audience_links?: EnsembleVoiceGroupAudienceLink[];
}>;

type AdminPracticeSection = PracticeSection & {
  ensemble_practice_section_audiences?: CanonicalPracticeSectionAudience[];
};

type AdminPracticeAssignment = PracticeAssignment & {
  practice_assignment_voice_groups?: EnsembleVoiceGroupAudienceLink[];
  pieces?: { id: string; slug: string; title: string } | null;
  rehearsals?: {
    ensemble_id: string | null;
    id: string;

    starts_at: string;
    type: string | null;
  } | null;
};

type AdminMeasureMap = MeasureTimeMap & {
  measure_time_map_entries?: MeasureTimeMapEntry[];
};

export type AdminPieceSummary = Readonly<{
  activeAssignmentCount: number;
  activePassageCount: number;
  fileCount: number;
  piece: Piece;
  projectTitles: readonly string[];
}>;

export type AdminPiecesModel = Readonly<{
  organizationId: string;
  pieces: readonly AdminPieceSummary[];
}>;

export type AdminPieceDetailModel = Readonly<{
  assignments: readonly AdminPracticeAssignment[];
  files: readonly AdminPieceFile[];
  maps: readonly AdminMeasureMap[];
  organizationId: string;
  piece: Piece;
  recordings: readonly RecordingWithUrl[];
  referenceRecordings: readonly PieceReferenceRecordingWithUrl[];
  sections: readonly AdminPracticeSection[];
}>;

export type AdminPracticeSummary = Readonly<{
  assignment: AdminPracticeAssignment;
  completedCount: number;
  openedCount: number;
}>;

export type AdminPracticeModel = Readonly<{
  assignments: readonly AdminPracticeSummary[];
  asOf: number;
  ensembleId: string;
  organizationId: string;
}>;

export type AdminPracticeDetailModel = Readonly<{
  assignment: AdminPracticeAssignment;
  completedCount: number;
  ensembleId: string;
  openedCount: number;
  organizationId: string;
}>;

export type AdminLearningModel = Readonly<{
  organizationId: string;
  resources: readonly LearningResource[];
}>;

export type AdminRecordingsModel = Readonly<{
  organizationId: string;
  recordings: readonly RecordingWithUrl[];
}>;

export type AdminRecordingDetailModel = Readonly<{
  organizationId: string;
  recording: RecordingWithUrl;
}>;

export async function loadAdminPieces(
  context: AdminRouteContext,
): Promise<AdminPiecesModel> {
  const organizationId = requireValidatedAdminReadContext(context);
  const { supabase } = context;
  const results = await Promise.all([
    supabase
      .from("pieces")
      .select("*")
      .order("title", { ascending: true })
      .order("id", { ascending: true }),
    supabase
      .from("piece_files")
      .select("id, piece_id"),
    supabase
      .from("practice_sections")
      .select("id, piece_id, is_active, is_standalone"),
    supabase
      .from("practice_assignments")
      .select("id, piece_id, is_active"),
    supabase
      .from("project_pieces")
      .select("piece_id, projects(id, title)")
      .order("sort_order", { ascending: true })
      .order("piece_id", { ascending: true }),
  ]);
  requirePieceFileRead(results[1], "admin_piece_files");
  results.forEach(throwIfReadFailed);

  const [piecesResult, filesResult, sectionsResult, assignmentsResult, projectsResult] =
    results;
  const pieces = ((piecesResult.data ?? []) as Piece[]);
  const files = (filesResult.data ?? []);
  const sections = (sectionsResult.data ?? []).filter(
    (section) => section.is_standalone !== false && section.is_active,
  );
  const assignments = (assignmentsResult.data ?? []).filter(
    (assignment) =>
      assignment.is_active,
  );
  const projectLinks = ((projectsResult.data ?? []) as ProjectLink[]);

  return Object.freeze({
    organizationId,
    pieces: Object.freeze(
      pieces.map((piece) =>
        Object.freeze({
          activeAssignmentCount: assignments.filter(
            (assignment) => assignment.piece_id === piece.id,
          ).length,
          activePassageCount: sections.filter(
            (section) => section.piece_id === piece.id,
          ).length,
          fileCount: files.filter((file) => file.piece_id === piece.id).length,
          piece,
          projectTitles: Object.freeze(
            projectLinks.flatMap((link) =>
              link.piece_id === piece.id && link.projects
                ? [link.projects.title]
                : [],
            ),
          ),
        }),
      ),
    ),
  });
}

export async function loadAdminPieceDetail(
  context: AdminRouteContext,
  pieceSlug: string,
): Promise<AdminPieceDetailModel | null> {
  const organizationId = requireValidatedAdminReadContext(context);
  const { supabase } = context;
  let pieceResult = await supabase
    .from("pieces")
    .select("*")
    .eq("slug", pieceSlug)
    .maybeSingle();
  throwIfReadFailed(pieceResult);
  if (!pieceResult.data && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu.test(pieceSlug)) {
    pieceResult = await supabase
      .from("pieces")
      .select("*")
      .eq("id", pieceSlug)
      .maybeSingle();
    throwIfReadFailed(pieceResult);
  }
  const piece = pieceResult.data as Piece | null;

  if (!piece) {
    return null;
  }

  const results = await Promise.all([
    supabase
      .from("piece_files")
      .select(
        ADMIN_PIECE_FILES_SELECT,
      )
      .eq("piece_id", piece.id)
      .order("sort_order", { ascending: true })
      .order("title", { ascending: true }),
    supabase
      .from("practice_sections")
      .select(
        "*, ensemble_practice_section_audiences:ensemble_practice_section_audiences!ensemble_practice_section_audiences_section_fkey(ensemble_id, audience_scope, voice_group_audience_links:ensemble_practice_section_voice_groups!ensemble_practice_section_voice_groups_audience_fkey(ensemble_id, voice_group_id, voice_groups:voice_groups!ensemble_practice_section_voice_groups_voice_group_fkey(id, ensemble_id, name, short_name, sort_order, is_active)))",
      )
      .eq("piece_id", piece.id)
      .order("sort_order", { ascending: true })
      .order("title", { ascending: true }),
    supabase
      .from("practice_assignments")
      .select(
        "*, practice_assignment_voice_groups:practice_assignment_voice_groups!practice_assignment_voice_groups_ensemble_assignment_fkey(ensemble_id, voice_group_id, voice_groups:voice_groups!practice_assignment_voice_groups_ensemble_voice_group_fkey(id, ensemble_id, name, short_name, sort_order, is_active)), pieces:pieces!practice_assignments_organization_piece_fkey(id, slug, title), rehearsals:rehearsals!practice_assignments_organization_ensemble_rehearsal_fkey(id, starts_at, type)",
      )
      .eq("piece_id", piece.id)
      .order("due_at", { ascending: true, nullsFirst: false }),
    supabase
      .from("measure_time_maps")
      .select("*, measure_time_map_entries(*)")
      .eq("piece_id", piece.id)
      .order("created_at", { ascending: false }),
    supabase
      .from("piece_reference_recordings")
      .select("*")
      .eq("piece_id", piece.id)
      .order("sort_order", { ascending: true })
      .order("title", { ascending: true }),
    supabase
      .from("recordings")
      .select(RECORDING_RELATIONS_SELECT)
      .eq("piece_id", piece.id)
      .order("recording_date", { ascending: false, nullsFirst: false })
      .order("title", { ascending: true }),
  ]);
  requirePieceFileRead(results[0], "admin_piece_files");
  results.forEach(throwIfReadFailed);
  const [filesResult, sectionsResult, assignmentsResult, mapsResult, referencesResult, recordingsResult] =
    results;
  const files = ((filesResult.data ?? []) as AdminPieceFile[]).filter(
    (file) =>
      file.piece_id === piece.id &&
      hasOnlyMatchingPieceFileAudiences(
        file.ensemble_piece_file_audiences,
      ),
  );
  const sections = ((sectionsResult.data ?? []) as AdminPracticeSection[]).filter(
    (section) =>
      section.is_standalone !== false &&
      section.piece_id === piece.id &&
      hasOnlyMatchingPracticeSectionAudiences(
        section.ensemble_practice_section_audiences,
      ),
  );
  const assignments = ((assignmentsResult.data ?? []) as unknown as AdminPracticeAssignment[]).filter(
    (assignment) =>
      assignment.piece_id === piece.id &&
      hasOnlyMatchingVoiceGroups(
        assignment.practice_assignment_voice_groups,
      ),
  );
  const maps = ((mapsResult.data ?? []) as AdminMeasureMap[]).filter(
    (map) =>
      map.piece_id === piece.id &&
      (map.measure_time_map_entries ?? []).every(
        (entry) => entry.map_id === map.id,
      ),
  );
  const references = (referencesResult.data ?? []).filter(
    (recording) =>
      recording.piece_id === piece.id,
  );
  const recordings = ((recordingsResult.data ?? []) as RecordingWithRelations[]).filter(
    (recording) =>
      recording.piece_id === piece.id,
  );
  const [signedFiles, signedReferences, signedRecordings] = await Promise.all([
    withSignedUrls(supabase, files, context.choirContext),
    withPieceReferenceRecordingSignedUrls(
      supabase,
      references,
      context.choirContext,
    ),
    withRecordingSignedUrls(supabase, recordings, context.choirContext),
  ]);

  return Object.freeze({
    assignments: Object.freeze(assignments),
    files: Object.freeze(signedFiles as AdminPieceFile[]),
    maps: Object.freeze(maps),
    organizationId,
    piece,
    recordings: Object.freeze(signedRecordings),
    referenceRecordings: Object.freeze(signedReferences),
    sections: Object.freeze(sections),
  });
}

export async function loadAdminPractice(
  context: EnsembleRouteContext,
): Promise<AdminPracticeModel> {
  if (context.role !== "owner" && context.role !== "admin") {
    throw new Error("An active organization owner or admin is required.");
  }
  const organizationId = context.organizationId;
  const { ensembleId } = context;
  const { supabase } = context.organizationContext;
  const results = await Promise.all([
    adminPracticeQuery(supabase, ensembleId),
    activeAdminMemberIds(supabase, ensembleId),
    supabase
      .from("user_resource_activity")
      .select("user_id, resource_id")
      .eq("resource_type", "practice_assignment"),
    assignmentCompletions(supabase, ensembleId),
  ]);
  results.forEach(throwIfReadFailed);
  const [assignmentsResult, membersResult, activityResult, completionResult] = results;
  const assignments = ((assignmentsResult.data ?? []) as unknown as AdminPracticeAssignment[]).filter(
    (assignment) =>
      assignment.ensemble_id === ensembleId &&
      hasOnlyMatchingVoiceGroups(
        assignment.practice_assignment_voice_groups,
        ensembleId,
      ) &&
      (!assignment.rehearsals ||
        (assignment.rehearsals.ensemble_id === ensembleId)),
  );
  const memberIds = new Set(
    (membersResult.data ?? [])
      .filter(
        (member) =>
          member.ensemble_id === ensembleId,
      )
      .map((member) => member.organization_memberships?.user_id)
      .filter((userId): userId is string => Boolean(userId)),
  );
  const completions = (completionResult.data ?? []).filter(row => memberIds.has(row.user_id));
  const activity = (activityResult.data ?? []).filter(
    (row) => memberIds.has(row.user_id),
  );

  return Object.freeze({
    assignments: Object.freeze(
      assignments.map((assignment) =>
        summarizeAssignment(assignment, activity, completions),
      ),
    ),
    asOf: Date.now(),
    ensembleId,
    organizationId,
  });
}

export async function loadAdminPracticeDetail(
  context: EnsembleRouteContext,
  assignmentId: string,
): Promise<AdminPracticeDetailModel | null> {
  if (context.role !== "owner" && context.role !== "admin") {
    throw new Error("An active organization owner or admin is required.");
  }
  const organizationId = context.organizationId;
  const { ensembleId } = context;
  const { supabase } = context.organizationContext;
  const assignmentResult = await adminPracticeQuery(
    supabase,
    ensembleId,
  )
    .eq("id", assignmentId)
    .maybeSingle();
  throwIfReadFailed(assignmentResult);
  const assignment = assignmentResult.data as AdminPracticeAssignment | null;

  if (
    !assignment ||
    assignment.ensemble_id !== ensembleId ||
    !hasOnlyMatchingVoiceGroups(
      assignment.practice_assignment_voice_groups,
      ensembleId,
    ) ||
    (assignment.rehearsals &&
      (assignment.rehearsals.ensemble_id !== ensembleId))
  ) {
    return null;
  }

  const [membersResult, activityResult, completionResult] = await Promise.all([
    activeAdminMemberIds(supabase, ensembleId),
    supabase
      .from("user_resource_activity")
      .select("user_id, resource_id")
      .eq("resource_type", "practice_assignment")
      .eq("resource_id", assignment.id),
    supabase.from("practice_assignment_completions").select("user_id, resource_id").eq("resource_id", assignment.id),
  ]);
  [membersResult, activityResult, completionResult].forEach(throwIfReadFailed);
  const memberIds = new Set(
    (membersResult.data ?? [])
      .filter(
        (member) =>
          member.ensemble_id === ensembleId,
      )
      .map((member) => member.organization_memberships?.user_id)
      .filter((userId): userId is string => Boolean(userId)),
  );
  const completions = (completionResult.data ?? []).filter(row => memberIds.has(row.user_id));
  const activity = (activityResult.data ?? []).filter(
    (row) =>
      row.resource_id === assignment.id &&
      memberIds.has(row.user_id),
  );
  const summary = summarizeAssignment(assignment, activity, completions);

  return Object.freeze({
    assignment,
    completedCount: summary.completedCount,
    ensembleId,
    openedCount: summary.openedCount,
    organizationId,
  });
}

export async function loadAdminLearning(
  context: AdminRouteContext,
): Promise<AdminLearningModel> {
  const organizationId = requireValidatedAdminReadContext(context);
  const result = await context.supabase
    .from("learning_resources")
    .select("*")
    .order("category", { ascending: true })
    .order("sort_order", { ascending: true })
    .order("title", { ascending: true })
    .order("id", { ascending: true });
  throwIfReadFailed(result);

  return Object.freeze({
    organizationId,
    resources: Object.freeze(
      ((result.data ?? []) as LearningResource[]),
    ),
  });
}

export async function loadAdminRecordings(
  context: AdminRouteContext,
): Promise<AdminRecordingsModel> {
  const organizationId = requireValidatedAdminReadContext(context);
  const result = await adminRecordingsQuery(context.supabase);
  throwIfReadFailed(result);
  const authorized = ((result.data ?? []) as RecordingWithRelations[]);
  const recordings = await withRecordingSignedUrls(
    context.supabase,
    authorized,
    context.choirContext,
  );

  return Object.freeze({
    organizationId,
    recordings: Object.freeze(recordings),
  });
}

export async function loadAdminRecordingDetail(
  context: AdminRouteContext,
  recordingId: string,
): Promise<AdminRecordingDetailModel | null> {
  const organizationId = requireValidatedAdminReadContext(context);
  const result = await adminRecordingsQuery(context.supabase)
    .eq("id", recordingId)
    .maybeSingle();
  throwIfReadFailed(result);
  const recording = result.data as RecordingWithRelations | null;

  if (
    !recording
  ) {
    return null;
  }

  const [signedRecording] = await withRecordingSignedUrls(
    context.supabase,
    [recording],
    context.choirContext,
  );

  return signedRecording
    ? Object.freeze({ organizationId, recording: signedRecording })
    : null;
}

function adminPracticeQuery(
  supabase: AuthenticatedClient,
  ensembleId: string,
) {
  return supabase
    .from("practice_assignments")
    .select(
      "*, practice_assignment_voice_groups:practice_assignment_voice_groups!practice_assignment_voice_groups_ensemble_assignment_fkey(ensemble_id, voice_group_id, voice_groups:voice_groups!practice_assignment_voice_groups_ensemble_voice_group_fkey(id, ensemble_id, name, short_name, sort_order, is_active)), pieces:pieces!practice_assignments_organization_piece_fkey(id, slug, title), rehearsals:rehearsals!practice_assignments_organization_ensemble_rehearsal_fkey(id, ensemble_id, starts_at, type)",
    )
    .eq("ensemble_id", ensembleId)
    .eq("practice_assignment_voice_groups.ensemble_id", ensembleId)
    .eq("practice_assignment_voice_groups.voice_groups.ensemble_id", ensembleId)
    .order("is_active", { ascending: false })
    .order("due_at", { ascending: true, nullsFirst: false })
    .order("title", { ascending: true });
}

function activeAdminMemberIds(
  supabase: AuthenticatedClient,
  ensembleId: string,
) {
  return supabase
    .from("ensemble_memberships")
    .select("ensemble_id, organization_memberships!inner(user_id, status, role)")
    .eq("ensemble_id", ensembleId)
    .eq("organization_memberships.status", "active")
    .in("organization_memberships.role", ["member", "admin", "owner"]);
}

function adminRecordingsQuery(
  supabase: AuthenticatedClient,
) {
  return supabase
    .from("recordings")
    .select(RECORDING_RELATIONS_SELECT)
    .order("recording_date", { ascending: false, nullsFirst: false })
    .order("title", { ascending: true })
    .order("created_at", { ascending: false })
    .order("id", { ascending: true });
}

function summarizeAssignment(
  assignment: AdminPracticeAssignment,
  activity: { resource_id: string; user_id: string }[],
  completions: { resource_id: string; user_id: string }[],
): AdminPracticeSummary {
  const relevant = activity.filter((row) => row.resource_id === assignment.id);

  return Object.freeze({
    assignment,
    completedCount: new Set(
      completions.filter((row) => row.resource_id === assignment.id).map((row) => row.user_id),
    ).size,
    openedCount: new Set(relevant.map((row) => row.user_id)).size,
  });
}

function hasOnlyMatchingVoiceGroups(
  links: readonly EnsembleVoiceGroupAudienceLink[] | undefined,
  ensembleId?: string,
) {
  return (links ?? []).every(
    (link) =>
      (!ensembleId || link.ensemble_id === ensembleId) &&
      link.voice_groups &&
      (!ensembleId || link.voice_groups.ensemble_id === ensembleId),
  );
}

function hasOnlyMatchingPieceFileAudiences(
  audiences: readonly CanonicalPieceFileAudience[] | undefined,
) {
  return (audiences ?? []).every(
    (audience) =>
      hasOnlyMatchingVoiceGroups(
        audience.voice_group_audience_links,
        audience.ensemble_id,
      ),
  );
}

function hasOnlyMatchingPracticeSectionAudiences(
  audiences: readonly CanonicalPracticeSectionAudience[] | undefined,
) {
  return (audiences ?? []).every(
    (audience) =>
      hasOnlyMatchingVoiceGroups(
        audience.voice_group_audience_links,
        audience.ensemble_id,
      ),
  );
}

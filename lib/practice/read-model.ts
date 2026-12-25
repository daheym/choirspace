import "server-only";
import { assignmentCompletions } from "@/lib/practice/completions";
import { loadAssignmentRetentionPolicy } from "./assignment-retention-store";
import { filterRetainedAssignments } from "./assignment-retention";

import { activeCalendarPeriodOrFilter } from "@/lib/calendar-period";
import { CURRENT_PIECE_STATUSES, PIECE_STATUSES, isMemberPieceAvailableInEnsemble } from "@/lib/pieces";
import type { OrganizationRouteContext } from "@/lib/access/organization-route-context";
import {
  REHEARSAL_VOICE_GROUP_RELATION,
  REHEARSAL_VOICE_GROUPS_RELATION,
} from "@/lib/rehearsal-relations";
import { filterVisiblePracticeSections } from "@/lib/practice-section-visibility";

const CONTEXTUAL_PRACTICE_SECTION_SELECT =
  "*, pieces!inner(title, slug, status, ensemble_pieces!inner(ensemble_id, status)), ensemble_practice_section_audiences:ensemble_practice_section_audiences!ensemble_practice_section_audiences_section_fkey(ensemble_id, audience_scope, is_active, voice_group_audience_links:ensemble_practice_section_voice_groups!ensemble_practice_section_voice_groups_audience_fkey(voice_group_id))";

export type PracticeReadContext = Pick<
  OrganizationRouteContext,
  "supabase" | "choirContext"
> &
  Readonly<{
    ensembleId: string;
    memberVoiceGroupId: string | null;
  }>;

export async function loadPracticeOverviewData(
  context: PracticeReadContext,
  { includeCompletion = false, includeArchivedPieces = false, guided = false, includeExpiredAssignments = false }: { includeCompletion?: boolean; includeArchivedPieces?: boolean; guided?: boolean; includeExpiredAssignments?: boolean } = {},
) {
  const { supabase, choirContext } = context;
  const ensembleId = context.ensembleId;
  const now = new Date().toISOString();

  const [
    { data: pieces, error: piecesError },
    { data: rehearsal },
    { data: assignments, error: assignmentsError },
    { data: activity },
    { data: difficultPassages, error: passagesError },
    { data: resourceActivity, error: completionError },
    { data: voiceGroup },
    retentionPolicy,
  ] = await Promise.all([
    supabase
      .from("pieces")
      .select("*, piece_files(*, ensemble_piece_file_audiences!inner(ensemble_id, audience_scope, ensemble_piece_file_voice_groups(voice_group_id, voice_groups(id, name, short_name, sort_order, is_active)))), project_pieces(projects(title)), ensemble_pieces!inner(ensemble_id, status)")
      .eq("piece_files.ensemble_piece_file_audiences.ensemble_id", ensembleId)
      .eq("ensemble_pieces.ensemble_id", ensembleId)
      .eq("ensemble_pieces.status", "active")
      .eq("is_visible", true)
      .in("status", [...(includeArchivedPieces ? PIECE_STATUSES : CURRENT_PIECE_STATUSES)])
      .order("title", { ascending: true })
      .order("id", { ascending: true }),
    supabase
      .from("rehearsals")
      .select(`*, ${REHEARSAL_VOICE_GROUPS_RELATION}(voice_group_id, ${REHEARSAL_VOICE_GROUP_RELATION}(id, name, short_name, sort_order, is_active)), rehearsal_pieces(note, sort_order, pieces(title, slug, practice_note))`)
      .eq("ensemble_id", ensembleId)
      .is("member_hidden_at", null)
      .or(activeCalendarPeriodOrFilter(now))
      .order("starts_at", { ascending: true })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("practice_assignments")
      .select("*, practice_assignment_voice_groups:practice_assignment_voice_groups!practice_assignment_voice_groups_ensemble_assignment_fkey(ensemble_id, voice_group_id, voice_groups:voice_groups!practice_assignment_voice_groups_ensemble_voice_group_fkey(id, name, short_name, sort_order, is_active)), pieces:pieces!practice_assignments_organization_piece_fkey(title, slug, status), rehearsals:rehearsals!practice_assignments_organization_ensemble_rehearsal_fkey(starts_at, type)")
      .eq("ensemble_id", ensembleId)
      .eq("practice_assignment_voice_groups.ensemble_id", ensembleId)
      .eq("is_active", true)
      .order("due_at", { ascending: true, nullsFirst: false })
      .order("created_at", { ascending: true })
      .order("title", { ascending: true })
      .order("id", { ascending: true }),
    supabase
      .from("user_piece_activity")
      .select("*")
      .eq("user_id", choirContext.userId)
      .order("last_opened_at", { ascending: false }),
    supabase
      .from("practice_sections")
      .select(CONTEXTUAL_PRACTICE_SECTION_SELECT)
      .eq("is_standalone", true)
      .eq("pieces.ensemble_pieces.ensemble_id", ensembleId)
      .eq("pieces.ensemble_pieces.status", "active")
      .eq("ensemble_practice_section_audiences.ensemble_id", ensembleId)
      .eq("ensemble_practice_section_audiences.is_active", true)
      .eq("is_active", true)
      .eq("pieces.is_visible", true)
      .in("pieces.status", guided ? [...(includeArchivedPieces ? PIECE_STATUSES : CURRENT_PIECE_STATUSES)] : includeArchivedPieces ? ["in_progress", "archived"] : ["in_progress"])
      .order("created_at", { ascending: false })
      .order("id", { ascending: true }),
    (includeCompletion || !includeExpiredAssignments)
      ? assignmentCompletions(supabase, ensembleId, choirContext.userId)
      : Promise.resolve({ data: [], error: null }),
    context.memberVoiceGroupId
      ? supabase
          .from("voice_groups")
          .select("name")
          .eq("ensemble_id", ensembleId)
          .eq("id", context.memberVoiceGroupId)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    loadAssignmentRetentionPolicy(context),
  ]);

  // An unreadable completion state must not make completed assignments appear open.
  if (completionError) throw completionError;
  if (guided && (piecesError || assignmentsError || passagesError)) throw piecesError || assignmentsError || passagesError;
  return {
    activity,
    assignments: includeExpiredAssignments ? assignments : filterRetainedAssignments(assignments ?? [], resourceActivity ?? [], retentionPolicy),
    retentionPolicy,
    difficultPassages: filterVisiblePracticeSections(
      difficultPassages ?? [],
      {
        ensembleId,
        memberVoiceGroupId: context.memberVoiceGroupId,
        role: choirContext.role,
      },
    ),
    pieces: (pieces ?? []).filter(piece => isMemberPieceAvailableInEnsemble(piece.status, piece.ensemble_pieces.map(link => link.status))),
    rehearsal,
    resourceActivity,
    voiceGroup,
  };
}

export async function loadPracticeAssignmentData(
  context: PracticeReadContext,
  assignmentId: string,
  { includeCompletion = false }: { includeCompletion?: boolean } = {},
) {
  const { supabase, choirContext } = context;
  const [{ data: assignment }, { data: resourceActivity, error: completionError }, retentionPolicy] = await Promise.all([
    supabase
      .from("practice_assignments")
      .select("*, practice_assignment_voice_groups:practice_assignment_voice_groups!practice_assignment_voice_groups_ensemble_assignment_fkey(ensemble_id, voice_group_id, voice_groups:voice_groups!practice_assignment_voice_groups_ensemble_voice_group_fkey(id, name, short_name, sort_order, is_active)), pieces:pieces!practice_assignments_organization_piece_fkey(title, slug), rehearsals:rehearsals!practice_assignments_organization_ensemble_rehearsal_fkey(starts_at, type)")
      .eq("ensemble_id", context.ensembleId)
      .eq("practice_assignment_voice_groups.ensemble_id", context.ensembleId)
      .eq("id", assignmentId)
      .maybeSingle(),
    supabase
          .from("practice_assignment_completions")
          .select("completed_at")
          .eq("user_id", choirContext.userId)
          .eq("resource_id", assignmentId)
          .maybeSingle(),
    loadAssignmentRetentionPolicy(context),
  ]);

  if (completionError) throw completionError;
  const retained = assignment && filterRetainedAssignments([assignment], resourceActivity ? [{ resource_id: assignment.id, completed_at: resourceActivity.completed_at }] : [], retentionPolicy)[0];
  return { assignment: retained || null, resourceActivity: includeCompletion ? resourceActivity : null };
}

export async function loadDifficultPassagesData(context: PracticeReadContext) {
  const { supabase, choirContext } = context;
  const { data: difficultPassages } = await supabase
    .from("practice_sections")
    .select(CONTEXTUAL_PRACTICE_SECTION_SELECT)
    .eq("is_standalone", true)
    .eq("pieces.ensemble_pieces.ensemble_id", context.ensembleId)
    .eq("pieces.ensemble_pieces.status", "active")
    .eq("ensemble_practice_section_audiences.ensemble_id", context.ensembleId)
    .eq("ensemble_practice_section_audiences.is_active", true)
    .eq("is_active", true)
    .eq("pieces.is_visible", true)
    .eq("pieces.status", "in_progress")
    .order("start_measure", { ascending: true, nullsFirst: false })
    .order("title", { ascending: true })
    .order("created_at", { ascending: true })
    .order("id", { ascending: true });

  return {
    difficultPassages: filterVisiblePracticeSections(
      difficultPassages ?? [],
      {
        ensembleId: context.ensembleId,
        memberVoiceGroupId: context.memberVoiceGroupId,
        role: choirContext.role,
      },
    ),
  };
}

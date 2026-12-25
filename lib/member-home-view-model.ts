import "server-only";
import { assignmentCompletions } from "@/lib/practice/completions";
import { loadAssignmentRetentionPolicy } from "@/lib/practice/assignment-retention-store";
import { filterRetainedAssignments } from "@/lib/practice/assignment-retention";

import {
  activeCalendarPeriodOrFilter,
  pastCalendarPeriodOrFilter,
} from "@/lib/calendar-period";
import { CURRENT_PIECE_STATUSES } from "@/lib/pieces";
import {
  buildMemberHomeViewModel,
  type MemberHomeAssignmentSource,
  type MemberHomeLastRehearsalSource,
  type MemberHomePieceSource,
  type MemberHomeRehearsalSource,
  type MemberHomeViewModel,
} from "@/lib/member-home-view-model-core";
import type { createClient } from "@/lib/supabase/server";
import type { ChoirContext } from "@/lib/access/organization-access";
import { buildOrganizationScopedPath } from "@/lib/access/organization-route";
import {
  buildEnsembleRehearsalsPath,
  buildEnsembleScopedPath,
} from "@/lib/access/ensemble-route";
import {
  REHEARSAL_VOICE_GROUP_RELATION,
  REHEARSAL_VOICE_GROUPS_RELATION,
} from "@/lib/rehearsal-relations";
import type {
  Profile,
  Project,
  UserPieceActivity,
  VisibleVoiceGroupMember,
} from "@/types/database";

export type { MemberHomeViewModel } from "@/lib/member-home-view-model-core";

export type MemberHomeLoaderContext = Readonly<{
  ensembleId: string;
  memberVoiceGroupId: string | null;
  participatesInEnsemble: boolean;
  supabase: Awaited<ReturnType<typeof createClient>>;
  profile: Pick<Profile, "display_name"> | null;
  choirContext: ChoirContext;
}>;

export async function getMemberHomeViewModel({
  supabase,
  profile,
  choirContext,
  ensembleId,
  memberVoiceGroupId,
  participatesInEnsemble,
}: MemberHomeLoaderContext): Promise<MemberHomeViewModel> {
  const organizationId = choirContext.organizationId;
  const voiceGroupId = memberVoiceGroupId;
  const now = new Date().toISOString();
  const voiceGroupQuery = voiceGroupId
    ? supabase
        .from("voice_groups")
        .select("name")
        .eq("ensemble_id", ensembleId)
        .eq("id", voiceGroupId)
        .maybeSingle()
    : Promise.resolve({ data: null, error: null });
  const voiceGroupMembersQuery = voiceGroupId
    ? supabase.rpc("get_visible_ensemble_voice_group_members", {
        target_ensemble_id: ensembleId,
        target_voice_group_id: voiceGroupId,
      })
    : Promise.resolve({
        data: [] as VisibleVoiceGroupMember[],
        error: null,
      });

  const [
    { data: nextRehearsal },
    { data: nextConcert },
    { data: lastRehearsal },
    { data: pieces },
    { data: assignments },
    { data: pieceActivity },
    { data: resourceActivity, error: completionError },
    { data: voiceGroupMembers, error: voiceGroupError },
    { data: voiceGroup },
    retentionPolicy,
  ] = await Promise.all([
    supabase
      .from("rehearsals")
      .select(`*, ${REHEARSAL_VOICE_GROUPS_RELATION}(ensemble_id, voice_group_id, ${REHEARSAL_VOICE_GROUP_RELATION}(id, ensemble_id, name, short_name, sort_order, is_active))`)
      .eq("ensemble_id", ensembleId)
      .eq("rehearsal_voice_groups.ensemble_id", ensembleId)
      .eq("rehearsal_voice_groups.voice_groups.ensemble_id", ensembleId)
      .is("member_hidden_at", null)
      .or(activeCalendarPeriodOrFilter(now))
      .order("starts_at", { ascending: true })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("projects")
      .select("*, project_ensembles!inner(ensemble_id)")
      .eq("project_ensembles.ensemble_id", ensembleId)
      .eq("is_published", true)
      .not("starts_at", "is", null)
      .gte("starts_at", now)
      .order("starts_at", { ascending: true, nullsFirst: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("rehearsals")
      .select(
        `*, ${REHEARSAL_VOICE_GROUPS_RELATION}(ensemble_id, voice_group_id, ${REHEARSAL_VOICE_GROUP_RELATION}(id, ensemble_id, name, short_name, sort_order, is_active)), rehearsal_pieces(worked_on_note, actually_rehearsed, sort_order, pieces(title, slug)), rehearsal_practice_sections:rehearsal_practice_sections!rehearsal_practice_sections_exact_rehearsal_fkey(ensemble_id, target_voice_group_id, sort_order, practice_sections:practice_sections!rehearsal_practice_sections_organization_section_fkey(id, title, start_measure, end_measure, pieces(title, slug)))`,
      )
      .eq("ensemble_id", ensembleId)
      .eq("rehearsal_voice_groups.ensemble_id", ensembleId)
      .eq("rehearsal_voice_groups.voice_groups.ensemble_id", ensembleId)
      .eq("rehearsal_practice_sections.ensemble_id", ensembleId)
      .is("member_hidden_at", null)
      .eq("is_cancelled", false)
      .or(pastCalendarPeriodOrFilter(now))
      .order("starts_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("pieces")
      .select(
        "id, title, slug, composer, category, project, status, practice_note, piece_files(file_type, is_sheet_music, is_musicxml_playback), project_pieces(projects(title)), ensemble_pieces!inner(ensemble_id, status)",
      )
      .eq("ensemble_pieces.ensemble_id", ensembleId)
      .eq("ensemble_pieces.status", "active")
      .eq("is_visible", true)
      .in("status", [...CURRENT_PIECE_STATUSES])
      .order("title", { ascending: true })
      .order("id", { ascending: true }),
    participatesInEnsemble
      ? supabase
          .from("practice_assignments")
          .select("*, practice_assignment_voice_groups:practice_assignment_voice_groups!practice_assignment_voice_groups_ensemble_assignment_fkey(ensemble_id, voice_group_id, voice_groups:voice_groups!practice_assignment_voice_groups_ensemble_voice_group_fkey(id, ensemble_id, name, short_name, sort_order, is_active)), pieces:pieces!practice_assignments_organization_piece_fkey(title, slug, status), rehearsals:rehearsals!practice_assignments_organization_ensemble_rehearsal_fkey(ensemble_id, starts_at, type)")
          .eq("is_active", true)
          .eq("ensemble_id", ensembleId)
          .eq("practice_assignment_voice_groups.ensemble_id", ensembleId)
          .order("due_at", { ascending: true, nullsFirst: false })
          .order("created_at", { ascending: true })
          .order("title", { ascending: true })
          .order("id", { ascending: true })
      : Promise.resolve({ data: [], error: null }),
    supabase
      .from("user_piece_activity")
      .select("*")
      .eq("user_id", choirContext.userId)
      .order("last_opened_at", { ascending: false }),
    assignmentCompletions(supabase, ensembleId, choirContext.userId),
    voiceGroupMembersQuery,
    voiceGroupQuery,
    loadAssignmentRetentionPolicy({ supabase, choirContext, ensembleId }),
  ]);

  if (completionError) throw completionError;
  return buildMemberHomeViewModel({
    buildHref: (segments, searchParams, hash = "") =>
      `${segments[0] === "practice" || segments[0] === "pieces"
        ? buildEnsembleScopedPath(
            organizationId,
            ensembleId,
            segments,
            searchParams,
          )
        : buildOrganizationScopedPath(
            organizationId,
            segments,
            searchParams,
          )}${hash}`,
    buildRehearsalHref: (ensembleId, rehearsalId) =>
      buildEnsembleRehearsalsPath(organizationId, ensembleId, [rehearsalId]),
    userId: choirContext.userId,
    profile,
    role: choirContext.role,
    voiceGroupId,
    voiceGroupName: voiceGroup?.name ?? null,
    nextRehearsal: nextRehearsal as MemberHomeRehearsalSource | null,
    nextConcert: nextConcert as Project | null,
    lastRehearsal: lastRehearsal as MemberHomeLastRehearsalSource | null,
    pieces: (pieces ?? []) as MemberHomePieceSource[],
    assignments: filterRetainedAssignments(assignments ?? [], resourceActivity ?? [], retentionPolicy) as unknown as MemberHomeAssignmentSource[],
    pieceActivity: (pieceActivity ?? []) as UserPieceActivity[],
    resourceActivity: resourceActivity ?? [],
    voiceGroupMembers: (voiceGroupMembers ?? []) as VisibleVoiceGroupMember[],
    voiceGroupLoadFailed: Boolean(voiceGroupError),
  });
}

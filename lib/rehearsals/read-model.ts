import "server-only";

import {
  activeCalendarPeriodOrFilter,
  pastCalendarPeriodOrFilter,
} from "@/lib/calendar-period";
import {
  REHEARSAL_VOICE_GROUP_RELATION,
  REHEARSAL_VOICE_GROUPS_RELATION,
} from "@/lib/rehearsal-relations";
import type { EnsembleRouteContext } from "@/lib/access/ensemble-route-context";
import type { RehearsalWithDetails } from "@/components/RehearsalDetails";

export type RehearsalsReadContext = Pick<
  EnsembleRouteContext,
  "ensembleId" | "ensembleMembership" | "organizationContext" | "organizationId"
>;

export const REHEARSAL_MEMBER_DETAILS_SELECT =
  `*, ${REHEARSAL_VOICE_GROUPS_RELATION}(voice_group_id, ${REHEARSAL_VOICE_GROUP_RELATION}(id, name, short_name, sort_order, is_active)), rehearsal_pieces(note, worked_on_note, planned, actually_rehearsed, sort_order, pieces(title, slug)), rehearsal_practice_sections:rehearsal_practice_sections!rehearsal_practice_sections_exact_rehearsal_fkey(ensemble_id, target_voice_group_id, sort_order, practice_sections:practice_sections!rehearsal_practice_sections_organization_section_fkey(id, title, start_measure, end_measure, pieces(title, slug))), practice_assignments:practice_assignments!practice_assignments_organization_ensemble_source_rehearsal_fke(id, title, description, due_at, is_active, pieces:pieces!practice_assignments_organization_piece_fkey(title, slug))`;

export async function loadVisibleRehearsals(
  context: RehearsalsReadContext,
  period: "upcoming" | "past",
  now = new Date(),
) {
  const { ensembleId } = context;
  const query = rehearsalMemberQuery(context)
    .is("member_hidden_at", null)
    .or(
      period === "upcoming"
        ? activeCalendarPeriodOrFilter(now.toISOString())
        : pastCalendarPeriodOrFilter(now.toISOString()),
    );

  const { data, error } = await query.order("starts_at", {
    ascending: period === "upcoming",
  });
  if (error) throw error;

  return ((data ?? []) as RehearsalWithDetails[]).filter(
    (rehearsal) =>
      rehearsal.ensemble_id === ensembleId,
  );
}

export async function loadVisibleRehearsal(
  context: RehearsalsReadContext,
  rehearsalId: string,
) {
  const { ensembleId } = context;
  const { data, error } = await rehearsalMemberQuery(context)
    .eq("id", rehearsalId)
    .is("member_hidden_at", null)
    .maybeSingle();
  if (error) throw error;
  const rehearsal = data as RehearsalWithDetails | null;

  return rehearsal &&
    rehearsal.ensemble_id === ensembleId
    ? rehearsal
    : null;
}

function rehearsalMemberQuery(context: RehearsalsReadContext) {
  const { ensembleId } = context;
  const { supabase } = context.organizationContext;

  return supabase
    .from("rehearsals")
    .select(REHEARSAL_MEMBER_DETAILS_SELECT)
    .eq("ensemble_id", ensembleId)
    .eq("rehearsal_voice_groups.ensemble_id", ensembleId)
    .eq("rehearsal_voice_groups.voice_groups.ensemble_id", ensembleId)
    .eq("rehearsal_practice_sections.ensemble_id", ensembleId)
    .eq("practice_assignments.ensemble_id", ensembleId);
}

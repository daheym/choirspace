import "server-only";

import type { EnsembleRouteContext } from "@/lib/access/ensemble-route-context";
import {
  buildEnsembleSettingsModel,
  type EnsembleSettingsModel,
} from "@/lib/ensemble/settings-core";

const referenceColumns = "ensemble_id, voice_group_id";

export async function loadEnsembleSettings(
  context: EnsembleRouteContext,
): Promise<EnsembleSettingsModel> {
  const { ensembleId, organizationId } = context;
  const supabase = context.organizationContext.supabase;
  const [
    voiceGroupsResult,
    ensembleMembershipsResult,
    organizationMembershipsResult,
    rehearsalAudiencesResult,
    pieceFileAudiencesResult,
    practiceAssignmentAudiencesResult,
    invitationAssignmentsResult,
  ] = await Promise.all([
    supabase
      .from("voice_groups")
      .select(
        "id, ensemble_id, name, short_name, sort_order, is_active",
      )
      .eq("ensemble_id", ensembleId)
      .order("sort_order", { ascending: true })
      .order("name", { ascending: true })
      .order("id", { ascending: true }),
    supabase
      .from("ensemble_memberships")
      .select(
        "organization_membership_id, ensemble_id, voice_group_id",
      )
      .eq("ensemble_id", ensembleId),
    supabase
      .from("organization_memberships")
      .select("id")
      .eq("status", "active"),
    supabase
      .from("rehearsal_voice_groups")
      .select(referenceColumns)
      .eq("ensemble_id", ensembleId),
    supabase
      .from("ensemble_piece_file_voice_groups")
      .select(referenceColumns)
      .eq("ensemble_id", ensembleId),
    supabase
      .from("practice_assignment_voice_groups")
      .select(referenceColumns)
      .eq("ensemble_id", ensembleId),
    supabase
      .from("choir_invitation_ensemble_assignments")
      .select(referenceColumns)
      .eq("ensemble_id", ensembleId),
  ]);

  const results = [
    voiceGroupsResult,
    ensembleMembershipsResult,
    organizationMembershipsResult,
    rehearsalAudiencesResult,
    pieceFileAudiencesResult,
    practiceAssignmentAudiencesResult,
    invitationAssignmentsResult,
  ];
  const failed = results.find((result) => result.error || !result.data);
  if (failed) {
    throw failed.error ?? new Error("Ensemble settings data is unavailable.");
  }

  const voiceGroups = voiceGroupsResult.data!;
  const ensembleMemberships = ensembleMembershipsResult.data!;
  const organizationMemberships = organizationMembershipsResult.data!;
  const rehearsalAudiences = rehearsalAudiencesResult.data!;
  const pieceFileAudiences = pieceFileAudiencesResult.data!;
  const practiceAssignmentAudiences = practiceAssignmentAudiencesResult.data!;
  const invitationAssignments = invitationAssignmentsResult.data!;

  return buildEnsembleSettingsModel({
    activeOrganizationMembershipIds: new Set(
      organizationMemberships.map((membership) => membership.id),
    ),
    ensembleId,
    ensembleMemberships,
    invitationAssignments: invitationAssignments.flatMap((reference) =>
      reference.ensemble_id && reference.voice_group_id ? [{
        ...reference,
        ensemble_id: reference.ensemble_id,
        voice_group_id: reference.voice_group_id,
      }] : [],
    ),
    organizationId,
    pieceFileAudiences,
    practiceAssignmentAudiences: practiceAssignmentAudiences.flatMap((reference) =>
      reference.ensemble_id ? [{ ...reference, ensemble_id: reference.ensemble_id }] : [],
    ),
    rehearsalAudiences: rehearsalAudiences.flatMap((reference) =>
      reference.ensemble_id ? [{ ...reference, ensemble_id: reference.ensemble_id }] : [],
    ),
    voiceGroups: voiceGroups.flatMap((voiceGroup) =>
      voiceGroup.ensemble_id
        ? [voiceGroup as typeof voiceGroup & { ensemble_id: string }]
        : [],
    ),
  });
}

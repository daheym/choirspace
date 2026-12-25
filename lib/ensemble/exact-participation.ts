import type { ChoirRole } from "@/lib/access/organization-access";

type ExactEnsembleMembershipRow = Readonly<{
  ensemble_id: string;
  id: string;

  organization_membership_id: string;
  voice_group_id: string | null;
}>;

export function resolveExactEnsembleParticipation<
  OrganizationId extends string,
  EnsembleId extends string,
>({
  ensembleId,
  organizationId,
  organizationMembershipId,
  role,
  row,
}: Readonly<{
  ensembleId: EnsembleId;
  organizationId: OrganizationId;
  organizationMembershipId: string;
  role: ChoirRole;
  row: ExactEnsembleMembershipRow | null;
}>) {
  if (!row) {
    if (role === "owner" || role === "admin") return null;
    throw new Error("An exact Ensemble participant association is required.");
  }

  if (
    row.organization_membership_id !== organizationMembershipId ||
    row.ensemble_id !== ensembleId
  ) {
    throw new Error("The Ensemble participant association is mismatched.");
  }

  return Object.freeze({
    ensembleId,
    id: row.id,
    organizationId,
    organizationMembershipId: row.organization_membership_id,
    voiceGroupId: row.voice_group_id,
  });
}

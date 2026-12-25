export type ProfileEnsembleMembership = Readonly<{
  ensembleId: string;
  ensembleName: string;
  ensembleSortOrder: number;
  ensembleStatus: "active" | "archived";
  voiceGroupId: string | null;
  voiceGroupName: string | null;
}>;

type EnsembleRow = Readonly<{
  id: string;

  name: string;
  sort_order: number;
  status: string;
}>;

type EnsembleMembershipRow = Readonly<{
  ensemble_id: string;

  organization_membership_id: string;
  voice_group_id: string | null;
}>;

type VoiceGroupRow = Readonly<{
  ensemble_id: string;
  id: string;
  name: string;

}>;

export class ProfileMembershipProjectionError extends Error {
  constructor() {
    super("Profile Ensemble memberships could not be projected safely.");
    this.name = "ProfileMembershipProjectionError";
  }
}

/**
 * Projects the signed-in person's exact Ensemble memberships. A Voice Group
 * is accepted only through its immutable UUID inside the same Ensemble; a
 * shared label in another Ensemble can never satisfy the association.
 */
export function projectProfileEnsembleMemberships({
  ensembleMemberships,
  ensembles,
  organizationMembershipId,
  voiceGroups,
}: {
  ensembleMemberships: readonly EnsembleMembershipRow[];
  ensembles: readonly EnsembleRow[];
  organizationMembershipId: string;
  voiceGroups: readonly VoiceGroupRow[];
}): readonly ProfileEnsembleMembership[] {
  const ensembleById = new Map(
    ensembles
      .map((ensemble) => [ensemble.id, ensemble]),
  );
  const voiceGroupById = new Map(
    voiceGroups
      .map((voiceGroup) => [voiceGroup.id, voiceGroup]),
  );

  const projected = ensembleMemberships.map((ensembleMembership) => {
    const ensemble = ensembleById.get(ensembleMembership.ensemble_id);
    const voiceGroup = ensembleMembership.voice_group_id
      ? voiceGroupById.get(ensembleMembership.voice_group_id)
      : null;
    if (
      ensembleMembership.organization_membership_id !== organizationMembershipId ||
      !ensemble ||
      !["active", "archived"].includes(ensemble.status) ||
      (ensembleMembership.voice_group_id &&
        (!voiceGroup || voiceGroup.ensemble_id !== ensemble.id))
    ) {
      throw new ProfileMembershipProjectionError();
    }

    return Object.freeze({
      ensembleId: ensemble.id,
      ensembleName: ensemble.name,
      ensembleSortOrder: ensemble.sort_order,
      ensembleStatus: ensemble.status as "active" | "archived",
      voiceGroupId: voiceGroup?.id ?? null,
      voiceGroupName: voiceGroup?.name ?? null,
    });
  });

  projected.sort(
    (left, right) =>
      left.ensembleSortOrder - right.ensembleSortOrder ||
      left.ensembleName.localeCompare(right.ensembleName) ||
      left.ensembleId.localeCompare(right.ensembleId),
  );
  return Object.freeze(projected);
}

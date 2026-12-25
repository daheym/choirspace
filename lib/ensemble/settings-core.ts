export type VoiceGroupReferenceCounts = Readonly<{
  ensembleMemberships: number;
  invitationAssignments: number;
  pieceFileAudiences: number;
  practiceAssignmentAudiences: number;
  rehearsalAudiences: number;
  total: number;
}>;

export type ManagedEnsembleVoiceGroup = Readonly<{
  id: string;
  isActive: boolean;
  name: string;
  participantCount: number;
  references: VoiceGroupReferenceCounts;
  shortName: string | null;
  sortOrder: number;
}>;

export type EnsembleSettingsModel = Readonly<{
  ensembleId: string;
  organizationId: string;
  participantCount: number;
  unassignedParticipantCount: number;
  voiceGroups: readonly ManagedEnsembleVoiceGroup[];
}>;

type VoiceGroupRow = Readonly<{
  ensemble_id: string;
  id: string;
  is_active: boolean;
  name: string;

  short_name: string | null;
  sort_order: number;
}>;

type EnsembleMembershipRow = Readonly<{
  ensemble_id: string;

  organization_membership_id: string;
  voice_group_id: string | null;
}>;

type VoiceGroupReferenceRow = Readonly<{
  ensemble_id: string;

  voice_group_id: string;
}>;

export class EnsembleSettingsProjectionError extends Error {
  constructor() {
    super("Ensemble settings data could not be projected safely.");
    this.name = "EnsembleSettingsProjectionError";
  }
}

export function buildEnsembleSettingsModel({
  activeOrganizationMembershipIds,
  ensembleId,
  ensembleMemberships,
  invitationAssignments,
  organizationId,
  pieceFileAudiences,
  practiceAssignmentAudiences,
  rehearsalAudiences,
  voiceGroups,
}: {
  activeOrganizationMembershipIds: ReadonlySet<string>;
  ensembleId: string;
  ensembleMemberships: readonly EnsembleMembershipRow[];
  invitationAssignments: readonly VoiceGroupReferenceRow[];
  organizationId: string;
  pieceFileAudiences: readonly VoiceGroupReferenceRow[];
  practiceAssignmentAudiences: readonly VoiceGroupReferenceRow[];
  rehearsalAudiences: readonly VoiceGroupReferenceRow[];
  voiceGroups: readonly VoiceGroupRow[];
}): EnsembleSettingsModel {
  const exactVoiceGroups = voiceGroups.filter((voiceGroup) => {
    if (
      voiceGroup.ensemble_id !== ensembleId
    ) {
      throw new EnsembleSettingsProjectionError();
    }
    return true;
  });
  const voiceGroupIds = new Set(exactVoiceGroups.map((voiceGroup) => voiceGroup.id));
  const exactMemberships = ensembleMemberships.filter((ensembleMembership) => {
    if (
      ensembleMembership.ensemble_id !== ensembleId ||
      (ensembleMembership.voice_group_id &&
        !voiceGroupIds.has(ensembleMembership.voice_group_id))
    ) {
      throw new EnsembleSettingsProjectionError();
    }
    return true;
  });
  const activeMemberships = exactMemberships.filter((ensembleMembership) =>
    activeOrganizationMembershipIds.has(
      ensembleMembership.organization_membership_id,
    ),
  );

  const references = {
    invitationAssignments,
    pieceFileAudiences,
    practiceAssignmentAudiences,
    rehearsalAudiences,
  } as const;
  for (const rows of Object.values(references)) {
    for (const row of rows) {
      if (
        row.ensemble_id !== ensembleId ||
        !voiceGroupIds.has(row.voice_group_id)
      ) {
        throw new EnsembleSettingsProjectionError();
      }
    }
  }

  const countReferences = (
    rows: readonly VoiceGroupReferenceRow[],
    voiceGroupId: string,
  ) => rows.filter((row) => row.voice_group_id === voiceGroupId).length;

  const projectedVoiceGroups = exactVoiceGroups.map((voiceGroup) => {
    const participantCount = activeMemberships.filter(
      (ensembleMembership) => ensembleMembership.voice_group_id === voiceGroup.id,
    ).length;
    const ensembleMembershipReferenceCount = exactMemberships.filter(
      (ensembleMembership) => ensembleMembership.voice_group_id === voiceGroup.id,
    ).length;
    const rehearsalAudienceCount = countReferences(
      rehearsalAudiences,
      voiceGroup.id,
    );
    const pieceFileAudienceCount = countReferences(
      pieceFileAudiences,
      voiceGroup.id,
    );
    const practiceAssignmentAudienceCount = countReferences(
      practiceAssignmentAudiences,
      voiceGroup.id,
    );
    const invitationAssignmentCount = countReferences(
      invitationAssignments,
      voiceGroup.id,
    );
    const total =
      ensembleMembershipReferenceCount +
      rehearsalAudienceCount +
      pieceFileAudienceCount +
      practiceAssignmentAudienceCount +
      invitationAssignmentCount;

    return Object.freeze({
      id: voiceGroup.id,
      isActive: voiceGroup.is_active,
      name: voiceGroup.name,
      participantCount,
      references: Object.freeze({
        ensembleMemberships: ensembleMembershipReferenceCount,
        invitationAssignments: invitationAssignmentCount,
        pieceFileAudiences: pieceFileAudienceCount,
        practiceAssignmentAudiences: practiceAssignmentAudienceCount,
        rehearsalAudiences: rehearsalAudienceCount,
        total,
      }),
      shortName: voiceGroup.short_name,
      sortOrder: voiceGroup.sort_order,
    });
  });
  projectedVoiceGroups.sort(
    (left, right) =>
      left.sortOrder - right.sortOrder ||
      left.name.localeCompare(right.name) ||
      left.id.localeCompare(right.id),
  );

  return Object.freeze({
    ensembleId,
    organizationId,
    participantCount: activeMemberships.length,
    unassignedParticipantCount: activeMemberships.filter(
      (ensembleMembership) => ensembleMembership.voice_group_id === null,
    ).length,
    voiceGroups: Object.freeze(projectedVoiceGroups),
  });
}

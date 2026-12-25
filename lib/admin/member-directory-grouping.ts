import type {
  AdminMemberDirectoryMember,
  AdminMemberEnsembleAssignment,
} from "@/lib/admin/members";
import type { OnboardingEnsembleOption } from "@/lib/member-onboarding";

const directoryViews = ["all", "ensemble_voice_group"] as const;

export type AdminMemberDirectoryView = (typeof directoryViews)[number];
export type AdminMemberDirectoryEnsembleFilter = "all" | "none" | string;

export type AdminMemberDirectoryVoiceGroup = Readonly<{
  id: string | null;
  members: readonly AdminMemberDirectoryMember[];
  name: string | null;
}>;

export type AdminMemberDirectoryEnsembleGroup = Readonly<{
  ensembleId: string;
  ensembleName: string;
  members: readonly AdminMemberDirectoryMember[];
  voiceGroups: readonly AdminMemberDirectoryVoiceGroup[];
}>;

export type AdminMemberDirectoryProjection = Readonly<{
  ensembleGroups: readonly AdminMemberDirectoryEnsembleGroup[];
  governanceOnly: readonly AdminMemberDirectoryMember[];
  organizationMembers: readonly AdminMemberDirectoryMember[];
  participantOccurrences: number;
  view: AdminMemberDirectoryView;
}>;

export function parseAdminMemberDirectoryView(
  value: string | undefined,
): AdminMemberDirectoryView {
  return directoryViews.includes(value as AdminMemberDirectoryView)
    ? value as AdminMemberDirectoryView
    : "ensemble_voice_group";
}

export function parseAdminMemberDirectoryEnsembleFilter(
  value: string | undefined,
  ensembles: readonly Pick<OnboardingEnsembleOption, "id">[],
): AdminMemberDirectoryEnsembleFilter {
  if (value === "none") return value;
  return ensembles.some((ensemble) => ensemble.id === value) ? value! : "all";
}

/** Invitation intent is for directory display; it does not grant participation. */
export function getMemberDirectoryDisplayAssignments(
  member: AdminMemberDirectoryMember,
): readonly AdminMemberEnsembleAssignment[] {
  const invitation = member.invitation;
  if (
    member.status === "pending" &&
    invitation?.onboardingMethod === "admin_invite" &&
    !invitation.acceptedAt &&
    !invitation.cancelledAt
  ) {
    return invitation.ensembleAssignments;
  }
  return member.ensembleAssignments;
}

export function buildAdminMemberDirectoryProjection({
  ensembleFilter,
  ensembles,
  locale,
  members,
  view,
}: Readonly<{
  ensembleFilter: AdminMemberDirectoryEnsembleFilter;
  ensembles: readonly OnboardingEnsembleOption[];
  locale: string;
  members: readonly AdminMemberDirectoryMember[];
  view: AdminMemberDirectoryView;
}>): AdminMemberDirectoryProjection {
  const compareMembers = memberComparator(locale);
  const activeEnsembleIds = new Set(ensembles.map((ensemble) => ensemble.id));
  const activeAssignments = new Map(
    members.map((member) => [
      member.id,
      getMemberDirectoryDisplayAssignments(member).filter(
        (assignment) =>
          assignment.ensembleStatus === "active" &&
          activeEnsembleIds.has(assignment.ensembleId),
      ),
    ]),
  );
  const governanceOnly = members
    .filter((member) => activeAssignments.get(member.id)?.length === 0)
    .toSorted(compareMembers);
  const organizationMembers = members
    .filter((member) => {
      const assignments = activeAssignments.get(member.id) ?? [];
      if (ensembleFilter === "none") return assignments.length === 0;
      if (ensembleFilter === "all") return true;
      return assignments.some(
        (assignment) => assignment.ensembleId === ensembleFilter,
      );
    })
    .toSorted(compareMembers);

  if (view === "all" || ensembleFilter === "none") {
    return Object.freeze({
      ensembleGroups: Object.freeze([]),
      governanceOnly: Object.freeze(
        ensembleFilter === "none" ? organizationMembers : [],
      ),
      organizationMembers: Object.freeze(organizationMembers),
      participantOccurrences: 0,
      view,
    });
  }

  const visibleEnsembles = ensembles.filter(
    (ensemble) =>
      ensembleFilter === "all" || ensemble.id === ensembleFilter,
  );
  const ensembleGroups = visibleEnsembles.flatMap((ensemble) => {
    const participants = members
      .filter((member) =>
        (activeAssignments.get(member.id) ?? []).some(
          (assignment) => assignment.ensembleId === ensemble.id,
        ),
      )
      .toSorted(compareMembers);
    if (participants.length === 0) return [];

    const voiceGroups = view === "ensemble_voice_group"
      ? buildVoiceGroups(ensemble.id, participants, compareMembers)
      : [];
    return [Object.freeze({
      ensembleId: ensemble.id,
      ensembleName: ensemble.name,
      members: Object.freeze(participants),
      voiceGroups: Object.freeze(voiceGroups),
    })];
  });

  return Object.freeze({
    ensembleGroups: Object.freeze(ensembleGroups),
    governanceOnly: Object.freeze(
      ensembleFilter === "all" ? governanceOnly : [],
    ),
    organizationMembers: Object.freeze(organizationMembers),
    participantOccurrences: ensembleGroups.reduce(
      (count, group) => count + group.members.length,
      0,
    ),
    view,
  });
}

function buildVoiceGroups(
  ensembleId: string,
  members: readonly AdminMemberDirectoryMember[],
  compareMembers: (
    left: AdminMemberDirectoryMember,
    right: AdminMemberDirectoryMember,
  ) => number,
) {
  const assignmentByMemberId = new Map<string, AdminMemberEnsembleAssignment>();
  for (const member of members) {
    const assignment = getMemberDirectoryDisplayAssignments(member).find(
      (candidate) => candidate.ensembleId === ensembleId,
    );
    if (assignment) assignmentByMemberId.set(member.id, assignment);
  }

  const namedGroups = new Map<
    string,
    { assignment: AdminMemberEnsembleAssignment; members: AdminMemberDirectoryMember[] }
  >();
  const noVoiceGroup: AdminMemberDirectoryMember[] = [];
  for (const member of members) {
    const assignment = assignmentByMemberId.get(member.id);
    if (!assignment?.voiceGroupId) {
      noVoiceGroup.push(member);
      continue;
    }

    const current = namedGroups.get(assignment.voiceGroupId) ?? {
      assignment,
      members: [],
    };
    current.members.push(member);
    namedGroups.set(assignment.voiceGroupId, current);
  }

  return [
    ...[...namedGroups.values()]
      .toSorted((left, right) =>
        left.assignment.voiceGroupSortOrder -
          right.assignment.voiceGroupSortOrder ||
        (left.assignment.voiceGroupName ?? "").localeCompare(
          right.assignment.voiceGroupName ?? "",
        ) ||
        (left.assignment.voiceGroupId ?? "").localeCompare(
          right.assignment.voiceGroupId ?? "",
        ))
      .map(({ assignment, members: groupMembers }) => Object.freeze({
        id: assignment.voiceGroupId,
        members: Object.freeze(groupMembers.toSorted(compareMembers)),
        name: assignment.voiceGroupName,
      })),
    ...(noVoiceGroup.length > 0
      ? [Object.freeze({
          id: null,
          members: Object.freeze(noVoiceGroup.toSorted(compareMembers)),
          name: null,
        })]
      : []),
  ];
}

function memberComparator(locale: string) {
  const collator = new Intl.Collator(locale, {
    numeric: true,
    sensitivity: "base",
  });
  return (
    left: AdminMemberDirectoryMember,
    right: AdminMemberDirectoryMember,
  ) =>
    collator.compare(left.displayName ?? "", right.displayName ?? "") ||
    left.id.localeCompare(right.id);
}

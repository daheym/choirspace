import "server-only";

import { memberListState, type MemberListState } from "@/lib/member-onboarding";
import type { AdminRouteContext } from "@/lib/access/admin-route-context";
import {
  roleHasCapability,
  type ChoirContext,
} from "@/lib/access/organization-access";
import type {
  ChoirInvitation,
  OrganizationMembership,
  Profile,
  UserActivitySummary,
} from "@/types/database";
import type { OnboardingEnsembleOption } from "@/lib/member-onboarding";

type AuthenticatedClient = AdminRouteContext["supabase"];

export type AdminMemberDirectoryMember = Readonly<{
  accountSetupStatus: OrganizationMembership["account_setup_status"];
  activity: Readonly<{
    lastActivityType: string | null;
    lastMeaningfulAt: string | null;
  }> | null;
  approvedAt: string | null;
  createdAt: string;
  deactivatedAt: string | null;
  displayName: string | null;
  email: string | null;
  guestCanViewSheetMusic: boolean;
  guestAccessExpiresAt: string | null;
  id: string;
  invitation: AdminMemberDirectoryInvitation | null;
  ensembleAssignments: readonly AdminMemberEnsembleAssignment[];
  onboardingMethod: OrganizationMembership["onboarding_method"];
  rejectedAt: string | null;
  role: OrganizationMembership["role"];
  state: MemberListState;
  status: OrganizationMembership["status"];
  userId: string;
}>;

export type AdminMemberDirectoryInvitation = Readonly<{
  acceptedAt: string | null;
  cancelledAt: string | null;
  deliveryStatus: ChoirInvitation["delivery_status"];
  displayName: string | null;
  email: string;
  expiresAt: string | null;
  guestAccessExpiresAt: string | null;
  guestCanViewSheetMusic: boolean;
  id: string;
  intendedRole: ChoirInvitation["intended_role"];
  lastSentAt: string | null;
  onboardingMethod: ChoirInvitation["onboarding_method"];
  ensembleAssignments: readonly AdminMemberEnsembleAssignment[];
}>;

export type AdminMemberEnsembleAssignment = Readonly<{
  ensembleId: string;
  ensembleName: string;
  ensembleSortOrder: number;
  ensembleStatus: "active" | "archived";
  voiceGroupId: string | null;
  voiceGroupName: string | null;
  voiceGroupSortOrder: number;
}>;

export type AdminMemberDirectoryModel = Readonly<{
  adminsCanManageAdmins: boolean;
  actor: Readonly<{
    membershipId: string;
    role: "owner" | "admin";
    userId: string;
  }>;
  counts: Readonly<{
    active: number;
    all: number;
    denied: number;
    guests: number;
    inactive: number;
    invitations: number;
    pending: number;
  }>;
  engagement: Readonly<{
    activeMemberCount: number;
    activeThisMonth: number;
    activeThisWeek: number;
  }>;
  members: readonly AdminMemberDirectoryMember[];
  invitations: readonly AdminMemberDirectoryInvitation[];
  organizationId: string;
  ensembles: readonly OnboardingEnsembleOption[];
}>;

const membershipColumns = [
  "id",
  "user_id",
  "email_normalized",
  "display_name",
  "role",
  "status",
  "guest_can_view_sheet_music",
  "guest_access_expires_at",
  "approved_at",
  "approved_by",
  "deactivated_at",
  "deactivated_by",
  "deactivation_reason",
  "rejected_at",
  "rejected_by",
  "reject_reason",
  "onboarding_method",
  "account_setup_status",
  "created_at",
  "updated_at",
].join(", ");

const profileColumns = [
  "id",
  "membership_id",
  "display_name",
  "role",
  "status",
].join(", ");

export async function loadAdminMemberDirectory({
  supabase,
  choirContext,
}: {
  supabase: AuthenticatedClient;
  choirContext: ChoirContext;
}): Promise<AdminMemberDirectoryModel> {
  const rows = await loadAdminMemberDirectoryRows({ supabase, choirContext });
  const organizationId = rows.organizationId;
  const memberships = rows.memberships;
  const profiles = rows.profiles;
  const ensembles = rows.ensembles;
  const activityRows = rows.activityRows;
  const engagement = rows.engagement;
  const invitations = rows.invitations;

  const membershipById = new Map(
    memberships.map((membership) => [membership.id, membership]),
  );
  const validProfileByMembershipId = new Map(
    profiles.flatMap((profile) => {
      const membership = membershipById.get(profile.membership_id);
      return membership &&
        profile.id === membership.user_id &&
        profile.role === membership.role &&
        profile.status === membership.status
        ? [[profile.membership_id, profile] as const]
        : [];
    }),
  );
  const memberUserIds = new Set(
    memberships.map((membership) => membership.user_id),
  );
  const activityByUserId = new Map(
    activityRows
      .filter(
        (activity) =>
          memberUserIds.has(activity.user_id),
      )
      .map((activity) => [activity.user_id, activity]),
  );
  const invitationByUserId = new Map<string, ChoirInvitation>();
  const invitationByEmail = new Map<string, ChoirInvitation>();
  for (const invitation of invitations) {
    if (invitation.cancelled_at) continue;
    if (invitation.auth_user_id && !invitationByUserId.has(invitation.auth_user_id)) {
      invitationByUserId.set(invitation.auth_user_id, invitation);
    }
    if (!invitationByEmail.has(invitation.email_normalized)) {
      invitationByEmail.set(invitation.email_normalized, invitation);
    }
  }
  const matchedInvitationIds = new Set<string>();

  const members = memberships.map((membership) => {
    const profile = validProfileByMembershipId.get(membership.id);
    const activity = activityByUserId.get(membership.user_id);
    const invitation = invitationByUserId.get(membership.user_id) ??
      (membership.email_normalized
        ? invitationByEmail.get(membership.email_normalized)
        : undefined);
    if (invitation) matchedInvitationIds.add(invitation.id);

    return Object.freeze({
      accountSetupStatus: membership.account_setup_status,
      activity: activity
        ? Object.freeze({
            lastActivityType: activity.last_activity_type,
            lastMeaningfulAt: activity.last_meaningful_at,
          })
        : null,
      approvedAt: membership.approved_at,
      createdAt: membership.created_at,
      deactivatedAt: membership.deactivated_at,
      displayName: membership.display_name ?? profile?.display_name ?? null,
      email: membership.status === "pending"
        ? membership.email_normalized
        : null,
      guestCanViewSheetMusic: membership.guest_can_view_sheet_music,
      guestAccessExpiresAt: membership.guest_access_expires_at,
      id: membership.id,
      invitation: invitation
        ? mapInvitation(invitation, rows.invitationAssignmentsByInvitationId)
        : null,
      ensembleAssignments: rows.memberAssignmentsByMembershipId.get(
        membership.id,
      ) ?? [],
      onboardingMethod: membership.onboarding_method,
      rejectedAt: membership.rejected_at,
      role: membership.role,
      state: memberListState(membership, invitation),
      status: membership.status,
      userId: membership.user_id,
    });
  });
  const unmatchedInvitations = invitations
    .filter(
      (invitation) =>
        !matchedInvitationIds.has(invitation.id) &&
        !invitation.cancelled_at &&
        (!invitation.accepted_at || invitation.delivery_status === "failed"),
    )
    .map((invitation) =>
      mapInvitation(invitation, rows.invitationAssignmentsByInvitationId),
    );

  return Object.freeze({
    adminsCanManageAdmins: rows.adminsCanManageAdmins,
    actor: Object.freeze({
      membershipId: choirContext.membershipId,
      role: choirContext.role as "owner" | "admin",
      userId: choirContext.userId,
    }),
    counts: Object.freeze({
      active: members.filter(
        (member) => member.status === "active" && member.role !== "guest",
      ).length,
      all: members.filter(
        (member) =>
          member.status !== "rejected" && member.status !== "blocked",
      ).length,
      denied: members.filter(
        (member) =>
          member.status === "rejected" || member.status === "blocked",
      ).length,
      guests: members.filter((member) => member.role === "guest").length,
      inactive: members.filter((member) => member.status === "inactive").length,
      invitations: members.filter((member) =>
        ["invited", "invitation_expired", "invitation_failed", "setup_required"]
          .includes(member.state)).length + unmatchedInvitations.length,
      pending: members.filter((member) => member.status === "pending").length,
    }),
    engagement,
    invitations: Object.freeze(unmatchedInvitations),
    members: Object.freeze(members),
    organizationId,
    ensembles,
  });
}

/**
 * Head count of memberships awaiting approval, for the Admin side panel badge.
 *
 * The directory model already carries this number, but the side panel renders
 * on every admin page while the full directory load belongs to the members page
 * alone, so the badge gets its own count-only query. Callers without directory
 * read capability get 0 rather than an error: a missing badge must never break
 * the navigation around it.
 */
export async function loadPendingMemberCount({
  supabase,
  choirContext,
}: {
  supabase: AuthenticatedClient;
  choirContext: ChoirContext;
}): Promise<number> {
  if (
    choirContext.status !== "active" ||
    !roleHasCapability(choirContext.role, "member_directory_read")
  ) {
    return 0;
  }

  const { count } = await supabase
    .from("organization_memberships")
    .select("id", { count: "exact", head: true })
    .eq("status", "pending");

  return count ?? 0;
}

export async function loadAdminMemberDirectoryRows({
  supabase,
  choirContext,
}: {
  supabase: AuthenticatedClient;
  choirContext: ChoirContext;
}) {
  const organizationId = choirContext.organizationId;
  if (
    choirContext.status !== "active" ||
    !roleHasCapability(
      choirContext.role,
      "member_directory_read",
    )
  ) {
    throw new Error("An active organization owner or admin is required.");
  }

  const [
    organizationResult,
    membershipsResult,
    profilesResult,
    ensemblesResult,
    voiceGroupsResult,
    ensembleMembershipsResult,
    invitationAssignmentsResult,
    activityResult,
    engagementResult,
    invitationsResult,
  ] = await Promise.all([
    supabase
      .from("choir")
      .select("id, admins_can_manage_admins")
      .eq("id", organizationId)
      .single(),
    supabase
      .from("organization_memberships")
      .select(membershipColumns)
      .order("status", { ascending: true })
      .order("display_name", { ascending: true }),
    supabase
      .from("profiles")
      .select(profileColumns),
    supabase
      .from("ensembles")
      .select("id, name, status, sort_order")
      .order("sort_order", { ascending: true })
      .order("name", { ascending: true }),
    supabase
      .from("voice_groups")
      .select("id, ensemble_id, name, is_active, sort_order")
      .not("ensemble_id", "is", null)
      .order("sort_order", { ascending: true })
      .order("name", { ascending: true }),
    supabase
      .from("ensemble_memberships")
      .select("organization_membership_id, ensemble_id, voice_group_id"),
    supabase
      .from("choir_invitation_ensemble_assignments")
      .select("invitation_id, ensemble_id, voice_group_id"),
    supabase
      .from("user_activity_summary")
      .select(
        "user_id, last_meaningful_at, last_activity_type",
      ),
    supabase.rpc("get_admin_engagement_overview", {
    }),
    supabase
      .from("choir_invitations")
      .select("*")
      .order("created_at", { ascending: false }),
  ]);

  for (const result of [
    organizationResult,
    membershipsResult,
    profilesResult,
    ensemblesResult,
    voiceGroupsResult,
    ensembleMembershipsResult,
    invitationAssignmentsResult,
    activityResult,
    engagementResult,
    invitationsResult,
  ]) {
    if (result.error) {
      throw result.error;
    }
  }

  const memberships = (
    (membershipsResult.data ?? []) as unknown as OrganizationMembership[]
  );
  const profiles = (
    (profilesResult.data ?? []) as unknown as Profile[]
  );
  const ensembleRows = (ensemblesResult.data ?? []);
  const voiceGroupRows = (voiceGroupsResult.data ?? []).filter(
    (voiceGroup) =>
      voiceGroup.ensemble_id !== null,
  );
  const ensembleById = new Map(ensembleRows.map((ensemble) => [ensemble.id, ensemble]));
  const voiceGroupById = new Map(voiceGroupRows.map((voiceGroup) => [voiceGroup.id, voiceGroup]));
  const mapAssignment = (assignment: {
    ensemble_id: string;
    voice_group_id: string | null;
  }): AdminMemberEnsembleAssignment | null => {
    const ensemble = ensembleById.get(assignment.ensemble_id);
    const voiceGroup = assignment.voice_group_id
      ? voiceGroupById.get(assignment.voice_group_id)
      : null;
    if (!ensemble || (voiceGroup && voiceGroup.ensemble_id !== ensemble.id)) return null;
    return Object.freeze({
      ensembleId: ensemble.id,
      ensembleName: ensemble.name,
      ensembleSortOrder: ensemble.sort_order,
      ensembleStatus: ensemble.status as "active" | "archived",
      voiceGroupId: voiceGroup?.id ?? null,
      voiceGroupName: voiceGroup?.name ?? null,
      voiceGroupSortOrder: voiceGroup?.sort_order ?? Number.MAX_SAFE_INTEGER,
    });
  };
  const memberAssignmentsByMembershipId = groupAssignments(
    ensembleMembershipsResult.data ?? [],
    "organization_membership_id",
    mapAssignment,
  );
  const invitationAssignmentsByInvitationId = groupAssignments(
    invitationAssignmentsResult.data ?? [],
    "invitation_id",
    mapAssignment,
  );
  const ensembles: readonly OnboardingEnsembleOption[] = ensembleRows
    .filter((ensemble) => ensemble.status === "active")
    .map((ensemble) => Object.freeze({
      id: ensemble.id,
      name: ensemble.name,
      voiceGroups: Object.freeze(
        voiceGroupRows
          .filter((voiceGroup) =>
            voiceGroup.ensemble_id === ensemble.id && voiceGroup.is_active,
          )
          .map((voiceGroup) => Object.freeze({
            id: voiceGroup.id,
            name: voiceGroup.name,
          })),
      ),
    }));
  const activityRows = (
    (activityResult.data ?? []) as UserActivitySummary[]
  );
  const invitations = (
    (invitationsResult.data ?? []) as ChoirInvitation[]
  );

  if (
    !organizationResult.data ||
    organizationResult.data.id !== organizationId
  ) {
    throw new Error("The organization governance setting is unavailable.");
  }

  return Object.freeze({
    adminsCanManageAdmins:
      organizationResult.data.admins_can_manage_admins,
    activityRows: Object.freeze(activityRows),
    engagement: Object.freeze({
      activeMemberCount: engagementResult.data?.[0]?.active_member_count ?? 0,
      activeThisMonth: engagementResult.data?.[0]?.active_this_month ?? 0,
      activeThisWeek: engagementResult.data?.[0]?.active_this_week ?? 0,
    }),
    invitations: Object.freeze(invitations),
    invitationAssignmentsByInvitationId,
    memberships: Object.freeze(memberships),
    memberAssignmentsByMembershipId,
    organizationId,
    profiles: Object.freeze(profiles),
    ensembles: Object.freeze(ensembles),
  });
}

function mapInvitation(
  invitation: ChoirInvitation,
  assignmentsByInvitationId: ReadonlyMap<
    string,
    readonly AdminMemberEnsembleAssignment[]
  >,
): AdminMemberDirectoryInvitation {
  return Object.freeze({
    acceptedAt: invitation.accepted_at,
    cancelledAt: invitation.cancelled_at,
    deliveryStatus: invitation.delivery_status,
    displayName: invitation.display_name,
    email: invitation.email_normalized,
    expiresAt: invitation.expires_at,
    guestAccessExpiresAt: invitation.guest_access_expires_at,
    guestCanViewSheetMusic: invitation.guest_can_view_sheet_music,
    id: invitation.id,
    intendedRole: invitation.intended_role,
    lastSentAt: invitation.last_sent_at,
    onboardingMethod: invitation.onboarding_method,
    ensembleAssignments: assignmentsByInvitationId.get(invitation.id) ?? [],
  });
}

function groupAssignments<
  Key extends string,
  Row extends {
    ensemble_id: string;
    voice_group_id: string | null;
  } & Record<Key, string>,
>(
  rows: readonly Row[],
  key: Key,
  mapAssignment: (row: Row) => AdminMemberEnsembleAssignment | null,
) {
  const grouped = new Map<string, AdminMemberEnsembleAssignment[]>();
  for (const row of rows) {
    const groupKey = row[key];
    const assignment = mapAssignment(row);
    if (typeof groupKey !== "string" || !assignment) continue;
    const current = grouped.get(groupKey) ?? [];
    current.push(assignment);
    grouped.set(groupKey, current);
  }
  for (const assignments of grouped.values()) {
    assignments.sort(
      (left, right) =>
        left.ensembleSortOrder - right.ensembleSortOrder ||
        left.ensembleName.localeCompare(right.ensembleName) ||
        left.ensembleId.localeCompare(right.ensembleId),
    );
  }
  return grouped;
}

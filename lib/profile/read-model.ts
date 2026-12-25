import "server-only";

import type { OrganizationRouteContext } from "@/lib/access/organization-route-context";
import type {
  OrganizationMembership,
  Profile,
} from "@/types/database";
import {
  projectProfileEnsembleMemberships,
  type ProfileEnsembleMembership,
} from "@/lib/profile/membership-projection";

export type ProfileReadContext = Pick<
  OrganizationRouteContext,
  "profile" | "supabase" | "choirContext"
>;

export type ProfileReadData = Readonly<{
  calendarSubscriptionActive: boolean;
  ensembleMemberships: readonly ProfileEnsembleMembership[];
  membership: OrganizationMembership;
  profile: Profile | null;
}>;

export async function loadProfileReadData(
  context: ProfileReadContext,
): Promise<ProfileReadData | null> {
  const { profile, supabase, choirContext } = context;
  const [
    membershipResult,
    ensembleMembershipsResult,
    ensemblesResult,
    voiceGroupsResult,
    calendarSubscriptionResult,
  ] =
    await Promise.all([
      supabase
        .from("organization_memberships")
        .select("*")
        .eq("id", choirContext.membershipId)
        .eq("user_id", choirContext.userId)
        .eq("status", "active")
        .maybeSingle(),
      supabase
        .from("ensemble_memberships")
        .select(
          "organization_membership_id, ensemble_id, voice_group_id",
        )
        .eq("organization_membership_id", choirContext.membershipId),
      supabase
        .from("ensembles")
        .select("id, name, sort_order, status"),
      supabase
        .from("voice_groups")
        .select("id, ensemble_id, name"),
      supabase
        .rpc("get_calendar_subscription_token", {
          target_membership_id: choirContext.membershipId,
        })
        .maybeSingle(),
    ]);
  const { data: membership } = membershipResult;
  const exactMembership = membership as OrganizationMembership | null;

  if (
    !exactMembership ||
    exactMembership.id !== choirContext.membershipId ||
    exactMembership.user_id !== choirContext.userId ||
    exactMembership.status !== "active" ||
    membershipResult.error ||
    ensembleMembershipsResult.error ||
    ensemblesResult.error ||
    voiceGroupsResult.error ||
    calendarSubscriptionResult.error ||
    (profile &&
      (profile.id !== choirContext.userId ||
        profile.membership_id !== choirContext.membershipId))
  ) {
    return null;
  }

  return Object.freeze({
    calendarSubscriptionActive: Boolean(calendarSubscriptionResult.data),
    ensembleMemberships: projectProfileEnsembleMemberships({
      ensembleMemberships: ensembleMembershipsResult.data ?? [],
      ensembles: ensemblesResult.data ?? [],
      organizationMembershipId: choirContext.membershipId,
      voiceGroups: (voiceGroupsResult.data ?? []).flatMap((voiceGroup) =>
        voiceGroup.ensemble_id ? [voiceGroup as typeof voiceGroup & { ensemble_id: string }] : [],
      ),
    }),
    membership: exactMembership,
    profile,
  });
}

import "server-only";

import { cache } from "react";
import { redirect } from "next/navigation";
import { resolveInvitationContinuationPath } from "@/lib/onboarding/invitation-continuation";
import { createPrivilegedDatabaseClient } from "@/lib/supabase/service-config";
import { getRequestAuth } from "@/lib/supabase/request-auth";
import {
  accountSetupBlocksAccess,
  isExpiredGuest,
} from "@/lib/access/organization-access";
import {
  resolveChoirContext,
  ChoirContextError,
} from "@/lib/access/choir-context";
import { assertWritesEnabled } from "@/lib/write-freeze";

export const getCurrentUserAndProfile = cache(async () => {
  const { supabase, userId } = await getRequestAuth();
  const user = userId ? { id: userId } : null;

  if (!user) {
    return {
      supabase,
      user: null,
      profile: null,
      choirContext: null,
    };
  }

  let choirContext = null;
  try {
    choirContext = await resolveChoirContext();
  } catch (error) {
    if (!(error instanceof ChoirContextError)) {
      throw error;
    }
  }

  // The membership is unique by user. Pending and inactive members can read
  // their own status even when they have no active choir context.
  const { data: canonicalMembership } = await supabase
    .from("organization_memberships")
    .select("*")
    .eq("user_id", user.id)
    .maybeSingle();

  let profile = null;
  if (canonicalMembership) {
    const { data } = await supabase
      .from("profiles")
      .select("*")
      .eq("membership_id", canonicalMembership.id)
      .eq("id", canonicalMembership.user_id)
      .maybeSingle();
    profile = data;
  }

  if (!profile && canonicalMembership) {
    try {
      const adminSupabase = createPrivilegedDatabaseClient();
      const hiddenProfileQuery = adminSupabase
        .from("profiles")
        .select("*")
        .eq("id", user.id)
        .eq("membership_id", canonicalMembership.id);
      const { data: hiddenProfile } = await hiddenProfileQuery.maybeSingle();

      profile = hiddenProfile;
    } catch {
      // Without the server-only key, missing profiles keep the existing pending fallback.
    }
  }

  return {
    supabase,
    user,
    profile,
    choirContext,
    canonicalMembership,
  };
});

export async function getAdminStatus() {
  const { choirContext } = await getCurrentUserAndProfile();

  return choirContext?.role === "admin" || choirContext?.role === "owner";
}

export async function getUserAndProfile({
  allowGuests = false,
  allowPendingInactive = false,
}: { allowGuests?: boolean; allowPendingInactive?: boolean } = {}) {
  const {
    supabase,
    user,
    profile,
    choirContext,
    canonicalMembership,
  } = await getCurrentUserAndProfile();

  if (!user) {
    redirect("/login");
  }

  // Guest expiry is effective immediately even before the cleanup sweep changes
  // the durable membership status. Treat that state as inactive for routing so
  // `/` and `/inactive-account` cannot redirect an expired guest to each other.
  const canonicalMembershipIsExpiredGuest =
    canonicalMembership?.status === "active" &&
    isExpiredGuest(
      canonicalMembership.role,
      canonicalMembership.guest_access_expires_at,
    );
  const status = canonicalMembershipIsExpiredGuest
    ? "inactive"
    : choirContext?.status ?? canonicalMembership?.status ?? "pending";
  if (
    !canonicalMembershipIsExpiredGuest &&
    canonicalMembership?.status === "active" &&
    accountSetupBlocksAccess(
      canonicalMembership.onboarding_method,
      canonicalMembership.account_setup_status,
    )
  ) {
    redirect("/account-setup");
  }
  const isActive = status === "active";
  const activeAdmin =
    isActive &&
    (choirContext?.role === "admin" || choirContext?.role === "owner");
  const activeGuest =
    isActive && choirContext?.role === "guest"
      ? !isExpiredGuest(
          choirContext.role,
          choirContext.guestAccessExpiresAt,
        )
      : false;

  if (!allowPendingInactive) {
    if (!choirContext && status === "active") {
      redirect("/inactive-account");
    }

    if (status === "pending") {
      // Admin invitation before the generic pending-approval fallback. This is the global choke
      // point every protected page shares, so the ordering holds wherever a
      // pending membership is met -- not only at the neutral entry point.
      const invitationContinuation = await resolveInvitationContinuationPath();
      redirect(invitationContinuation ?? "/pending-approval");
    }

    if (status === "inactive" || status === "rejected" || status === "blocked") {
      redirect("/inactive-account");
    }

    if (choirContext?.role === "guest" && !activeGuest) {
      redirect("/inactive-account");
    }
  }

  if (!allowGuests && activeGuest) {
    redirect("/concerts");
  }

  return {
    supabase,
    user,
    profile,
    choirContext,
    status,
    isActive,
    isAdmin: activeAdmin,
    isGuest: activeGuest,
  };
}

export async function requireAdmin() {
  const context = await requireActiveMember();

  if (!context.isAdmin) {
    redirect("/");
  }

  return context;
}

export async function requireActiveMember({
  allowGuests = false,
}: { allowGuests?: boolean } = {}) {
  const context = await getUserAndProfile({ allowGuests });

  if (!context.choirContext) {
    redirect("/inactive-account");
  }

  return {
    ...context,
    choirContext: context.choirContext,
  };
}

export async function requireWritableAdmin() {
  assertWritesEnabled();
  return requireAdmin();
}

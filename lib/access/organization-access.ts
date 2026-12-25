import "server-only";

import { ORGANIZATION_SETTINGS_ID } from "@/lib/organization/constants";
import { isAccountDeletionPending } from "@/lib/account-deletion/pending-lock";
import { getRequestAuth } from "@/lib/supabase/request-auth";
import { parseOrganizationRouteId } from "@/lib/access/organization-route";
import type { AccountSetupStatus, OnboardingMethod } from "@/types/database";

export type ChoirRole = "owner" | "admin" | "member" | "guest";

export type ChoirContext = Readonly<{
  organizationId: typeof ORGANIZATION_SETTINGS_ID;
  membershipId: string;
  accountSetupStatus: AccountSetupStatus;
  userId: string;
  role: ChoirRole;
  guestCanViewSheetMusic: boolean;
  guestAccessExpiresAt: string | null;
  displayName: string | null;
  status: "active";
}>;

export const ORGANIZATION_CAPABILITIES = [
  "content_read",
  "content_management",
  "member_directory_read",
  "membership_administration",
  "role_administration",
  "voice_groups_management",
  "owner_transfer",
  "organization_settings_management",
  "audit_read",
] as const;

export type OrganizationCapability =
  (typeof ORGANIZATION_CAPABILITIES)[number];

const rolesByCapability: Readonly<
  Record<OrganizationCapability, readonly ChoirRole[]>
> = {
  content_read: ["owner", "admin", "member"],
  content_management: ["owner", "admin"],
  member_directory_read: ["owner", "admin"],
  membership_administration: ["owner", "admin"],
  role_administration: ["owner", "admin"],
  voice_groups_management: ["owner", "admin"],
  owner_transfer: ["owner"],
  organization_settings_management: ["owner", "admin"],
  audit_read: ["owner", "admin"],
};

export function roleHasCapability(
  role: ChoirRole,
  capability: OrganizationCapability,
) {
  const allowedRoles = rolesByCapability[capability];
  return allowedRoles?.includes(role) ?? false;
}

export class ChoirContextError extends Error {
  constructor() {
    super("An active choir membership is required.");
    this.name = "ChoirContextError";
  }
}

export function accountSetupBlocksAccess(
  onboardingMethod: OnboardingMethod,
  accountSetupStatus: AccountSetupStatus,
) {
  // Accepted email invitations deliberately grant membership before the member
  // chooses a durable password. Directly created accounts are different: their
  // recovery-link session exists only to finish mandatory account setup.
  return onboardingMethod === "admin_created" && accountSetupStatus !== "ready";
}

type OrganizationAccessOptions = Readonly<{
  allowIncompleteAdminCreatedSetup?: boolean;
}>;

export async function resolveOrganizationAccess(
  organizationId: string,
  requiredCapability?: OrganizationCapability,
  options: OrganizationAccessOptions = {},
): Promise<ChoirContext> {
  const parsedOrganizationId = parseOrganizationRouteId(organizationId);
  if (!parsedOrganizationId.ok) {
    throw new ChoirContextError();
  }

  const {
    error: claimsError,
    supabase,
    userId,
  } = await getRequestAuth();

  if (claimsError || !userId) {
    throw new ChoirContextError();
  }

  // A pending global account deletion denies choir access to every session of
  // this identity, on every device, for as long as the request stands. Checked
  // here rather than only at sign-in because an access token issued before the
  // request stays valid until it expires, and this is the gate every
  // organization-scoped page, action, and route handler passes through.
  if (await isAccountDeletionPending()) {
    throw new ChoirContextError();
  }

  const { data: membership, error: membershipError } = await supabase
    .from("organization_memberships")
    .select(
      "id, user_id, role, status, onboarding_method, account_setup_status, guest_can_view_sheet_music, guest_access_expires_at, display_name",
    )
    .eq("user_id", userId)
    .eq("status", "active")
    .maybeSingle();
  if (
    membershipError ||
    !membership ||
    membership.user_id !== userId ||
    membership.status !== "active" ||
    !isChoirRole(membership.role) ||
    isExpiredGuest(membership.role, membership.guest_access_expires_at) ||
    (!options.allowIncompleteAdminCreatedSetup &&
      accountSetupBlocksAccess(
        membership.onboarding_method,
        membership.account_setup_status,
      )) ||
    (requiredCapability &&
      !roleHasCapability(membership.role, requiredCapability))
  ) {
    throw new ChoirContextError();
  }

  return Object.freeze({
    organizationId: ORGANIZATION_SETTINGS_ID,
    membershipId: membership.id,
    accountSetupStatus: membership.account_setup_status,
    userId,
    role: membership.role,
    guestCanViewSheetMusic: membership.guest_can_view_sheet_music,
    guestAccessExpiresAt: membership.guest_access_expires_at,
    displayName: membership.display_name,
    status: "active",
  });
}

export function isChoirRole(value: string): value is ChoirRole {
  return ["owner", "admin", "member", "guest"].includes(value);
}

export function isExpiredGuest(role: ChoirRole, expiresAt: string | null) {
  if (role !== "guest" || expiresAt === null) {
    return false;
  }

  const expiresAtTime = Date.parse(expiresAt);
  return !Number.isFinite(expiresAtTime) || expiresAtTime <= Date.now();
}

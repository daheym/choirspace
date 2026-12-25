import type {
  ChoirInvitation,
  OnboardingMethod,
  OrganizationMembership,
  OrganizationRole,
  UserRole,
} from "@/types/database";
import { localDateTimeToIso } from "@/lib/format";

export type AdminOnboardingMode = "invite" | "create_user" | "create_guest";
export type MemberOnboardingActionState = {
  status: "idle" | "error";
  message?: string;
};

export const initialMemberOnboardingActionState: MemberOnboardingActionState = {
  status: "idle",
};

export type MemberListState =
  | "pending_self_signup"
  | "invited"
  | "invitation_expired"
  | "invitation_failed"
  | "setup_required"
  | "active"
  | "inactive"
  | "rejected"
  | "blocked"
  | "guest"
  | "guest_expiring"
  | "guest_expired";

export type OnboardingValidationError =
  | "invalid_email"
  | "display_name_required"
  | "display_name_too_long"
  | "invalid_role"
  | "invalid_ensemble_assignments"
  | "invalid_guest_expiry";

export type AdminOnboardingInput = {
  email: string;
  displayName: string | null;
  role: UserRole;
  ensembleAssignments: EnsembleAssignmentInput[];
  guestAccessExpiresAt: string | null;
  guestCanViewSheetMusic: boolean;
};

export type EnsembleAssignmentInput = Readonly<{
  ensembleId: string;
  voiceGroupId: string | null;
}>;

export type OnboardingEnsembleOption = Readonly<{
  id: string;
  name: string;
  voiceGroups: readonly Readonly<{
    id: string;
    name: string;
  }>[];
}>;

export const ADMIN_ONBOARDING_RATE_LIMIT = 10;
export const ADMIN_ONBOARDING_RATE_WINDOW_MINUTES = 15;
export const DEFAULT_INVITATION_EXPIRY_HOURS = 24;

export function canManuallyApproveMembership({
  onboardingMethod,
  role,
  status,
}: {
  onboardingMethod: OnboardingMethod;
  role: OrganizationRole;
  status: OrganizationMembership["status"];
}) {
  // Email invitations are accepted by their recipient. The legacy approval
  // action exists only for retained self-signup rows; activating an invitation
  // here would leave its one-use Auth link open while making acceptance fail.
  return (
    status === "pending" &&
    role !== "owner" &&
    onboardingMethod === "self_signup"
  );
}

// Supabase Auth enforces a short, variable per-recipient cooldown (observed
// ~20-60s) between two emails to the same address; the server-side 429 stays
// authoritative. This is only a client-side debounce so an admin cannot
// accidentally fire several resend requests in a row before the first one
// even completes.
export const RESEND_INVITATION_CLIENT_COOLDOWN_SECONDS = 30;

export function resendCooldownRemainingSeconds(
  cooldownEndsAt: number,
  now = Date.now(),
) {
  return Math.max(0, Math.ceil((cooldownEndsAt - now) / 1000));
}

const allowedRoles = new Set<UserRole>(["member", "guest", "admin"]);
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function normalizeEmail(value: string) {
  return value.trim().toLowerCase();
}

export function onboardingMethodForMode(
  mode: AdminOnboardingMode,
): Exclude<OnboardingMethod, "self_signup"> {
  return mode === "invite" ? "admin_invite" : "admin_created";
}

export function invitationExpiryHours(value = process.env.CHOIR_INVITATION_EXPIRY_HOURS) {
  const hours = Number(value ?? DEFAULT_INVITATION_EXPIRY_HOURS);

  return Number.isInteger(hours) && hours >= 1 && hours <= 168
    ? hours
    : DEFAULT_INVITATION_EXPIRY_HOURS;
}

export function invitationExpiresAt(
  now = new Date(),
  hours = invitationExpiryHours(),
) {
  return new Date(now.getTime() + hours * 60 * 60 * 1000).toISOString();
}

export function parseAdminOnboardingInput(
  mode: AdminOnboardingMode,
  formData: FormData,
): { data?: AdminOnboardingInput; error?: OnboardingValidationError } {
  const email = normalizeEmail(String(formData.get("email") ?? ""));
  const displayNameValue = String(formData.get("display_name") ?? "").trim();
  const rawRole =
    mode === "create_guest"
      ? "guest"
      : String(formData.get("role") ?? "member").trim().toLowerCase();
  const ensembleAssignments = parseEnsembleAssignments(
    String(formData.get("ensemble_assignments") ?? "[]"),
  );
  const rawGuestExpiry = String(
    formData.get("guest_access_expires_at") ?? "",
  ).trim();

  if (email.length > 254 || !emailPattern.test(email)) {
    return { error: "invalid_email" };
  }

  if (mode !== "invite" && !displayNameValue) {
    return { error: "display_name_required" };
  }

  if (displayNameValue.length > 120) {
    return { error: "display_name_too_long" };
  }

  if (!allowedRoles.has(rawRole as UserRole)) {
    return { error: "invalid_role" };
  }

  if (!ensembleAssignments) {
    return { error: "invalid_ensemble_assignments" };
  }

  let guestAccessExpiresAt: string | null = null;
  if (rawRole === "guest" && rawGuestExpiry) {
    let parsedExpiry: Date;
    try {
      parsedExpiry = new Date(localDateTimeToIso(rawGuestExpiry));
    } catch {
      return { error: "invalid_guest_expiry" };
    }
    if (
      !Number.isFinite(parsedExpiry.getTime()) ||
      parsedExpiry.getTime() <= Date.now()
    ) {
      return { error: "invalid_guest_expiry" };
    }
    guestAccessExpiresAt = parsedExpiry.toISOString();
  }

  return {
    data: {
      email,
      displayName: displayNameValue || null,
      role: rawRole as UserRole,
      ensembleAssignments,
      guestAccessExpiresAt,
      guestCanViewSheetMusic:
        rawRole === "guest" &&
        formData.get("guest_can_view_sheet_music") === "on",
    },
  };
}

export function parseEnsembleAssignments(
  serialized: string,
): EnsembleAssignmentInput[] | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(serialized);
  } catch {
    return null;
  }

  if (!Array.isArray(parsed) || parsed.length > 100) return null;
  const seen = new Set<string>();
  const result: EnsembleAssignmentInput[] = [];

  for (const item of parsed) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return null;
    const keys = Object.keys(item);
    if (keys.some((key) => !["ensembleId", "voiceGroupId"].includes(key))) {
      return null;
    }
    const candidate = item as Record<string, unknown>;
    const ensembleId = candidate.ensembleId;
    const voiceGroupId = candidate.voiceGroupId ?? null;
    if (
      typeof ensembleId !== "string" ||
      !uuidPattern.test(ensembleId) ||
      (voiceGroupId !== null &&
        (typeof voiceGroupId !== "string" || !uuidPattern.test(voiceGroupId))) ||
      seen.has(ensembleId)
    ) {
      return null;
    }
    seen.add(ensembleId);
    result.push({ ensembleId, voiceGroupId });
  }

  return result;
}

export function ensembleAssignmentsRpcPayload(
  assignments: readonly EnsembleAssignmentInput[],
) {
  return assignments.map((assignment) => ({
    ensemble_id: assignment.ensembleId,
    voice_group_id: assignment.voiceGroupId,
  }));
}

export function invitationIsOpen(invitation: ChoirInvitation) {
  return !invitation.accepted_at && !invitation.cancelled_at;
}

export function invitationIsExpired(
  invitation: ChoirInvitation,
  now = Date.now(),
) {
  return Boolean(
    invitationIsOpen(invitation) &&
      invitation.expires_at &&
      Date.parse(invitation.expires_at) <= now,
  );
}

export function shouldDisplayMemberEmail(
  membership: Pick<OrganizationMembership, "status">,
) {
  return membership.status === "pending";
}

export function memberListState(
  membership: Pick<
    OrganizationMembership,
    "status" | "account_setup_status" | "role" | "guest_access_expires_at"
  >,
  invitation?: ChoirInvitation,
  now = Date.now(),
): MemberListState {
  if (
    invitation?.onboarding_method === "admin_invite" &&
    invitationIsOpen(invitation)
  ) {
    if (invitation.delivery_status === "failed") {
      return "invitation_failed";
    }

    return invitationIsExpired(invitation, now)
      ? "invitation_expired"
      : "invited";
  }

  if (membership.status === "pending") {
    return "pending_self_signup";
  }

  if (membership.status !== "active") {
    return membership.status;
  }

  if (membership.account_setup_status === "delivery_failed") {
    return "invitation_failed";
  }

  if (membership.account_setup_status !== "ready") {
    return "setup_required";
  }

  if (membership.role === "guest") {
    if (
      membership.guest_access_expires_at &&
      Date.parse(membership.guest_access_expires_at) <= now
    ) {
      return "guest_expired";
    }

    if (
      membership.guest_access_expires_at &&
      Date.parse(membership.guest_access_expires_at) <= now + 14 * 24 * 60 * 60 * 1000
    ) {
      return "guest_expiring";
    }

    return "guest";
  }

  return "active";
}

export function safeDeliveryError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/[\r\n]+/g, " ").slice(0, 500);
}

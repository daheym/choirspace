import "server-only";

import type {
  AdminOnboardingInput,
  AdminOnboardingMode,
} from "@/lib/member-onboarding";
import { normalizeEmail } from "@/lib/member-onboarding";
import { AuthEmailRateLimitError } from "@/lib/supabase/auth-email-errors";

export { AuthEmailRateLimitError };
import {
  InvitationAuthIdentityError,
  isAuthEmailExistsError,
  validateOnboardingAuthUser,
  type OnboardingAuthUser,
} from "@/lib/supabase/privileged-client";
import { createPrivilegedDatabaseClient } from "@/lib/supabase/service-config";
import type { createClient } from "@/lib/supabase/server";
import type { ChoirContext } from "@/lib/access/choir-context";
import type {
  ChoirInvitation,
  InvitationDeliveryKind,
  OrganizationMembership,
} from "@/types/database";

/**
 * The acting administrator's request client.
 *
 * Every membership write in the onboarding flow goes through a SECURITY
 * DEFINER control-plane RPC that re-authorizes the caller's JWT, so these
 * calls must not use the privileged service client: `service_role` is
 * SELECT-only on `public.organization_memberships` and holds no EXECUTE grant
 * on the transitions.
 */
export type OnboardingControlPlaneClient = Awaited<
  ReturnType<typeof createClient>
>;

export type AuthIdentityOperations = Readonly<{
  createUser: () => Promise<OnboardingAuthUser | null>;
  findUserByEmail: (email: string) => Promise<OnboardingAuthUser | null>;
  findUserById: (
    userId: string,
    invitationEmail: string,
  ) => Promise<OnboardingAuthUser>;
  /**
   * Last-resort lookup straight in the Auth directory.
   *
   * Only reachable from a retry that already holds the invitation and
   * organization it belongs to. It exists for the orphan state a failed first
   * attempt leaves behind: a real Auth identity with no membership and no
   * `auth_user_id` on the invitation, which neither of the lookups above can
   * see.
   */
  findUserInAuthDirectory: (
    email: string,
  ) => Promise<OnboardingAuthUser | null>;
  inviteUser: () => Promise<OnboardingAuthUser | null>;
}>;

export type OnboardingAuthSideOutcome =
  | "none"
  | "existing_identity"
  | "invitation_requested"
  | "auth_user_created";

export type OnboardingPersistenceMessageKey =
  | "admin_management_restricted"
  | "record_failed"
  | "record_failed_after_auth_success";

export class OnboardingRecordPersistenceError extends Error {
  constructor(
    readonly authSideOutcome: OnboardingAuthSideOutcome,
    cause: unknown,
  ) {
    super("onboarding_record_persistence_failed", { cause });
    this.name = "OnboardingRecordPersistenceError";
  }
}

export function onboardingPersistenceMessageKey(
  error: OnboardingRecordPersistenceError,
): OnboardingPersistenceMessageKey {
  if (errorMessage(error.cause).includes("admin_management_restricted_to_owner")) {
    return "admin_management_restricted";
  }
  return error.authSideOutcome === "invitation_requested" ||
      error.authSideOutcome === "auth_user_created"
    ? "record_failed_after_auth_success"
    : "record_failed";
}

export function onboardingFlowMessageKey(error: unknown) {
  if (error instanceof OnboardingRecordPersistenceError) {
    return onboardingPersistenceMessageKey(error);
  }
  if (
    error instanceof Error &&
    error.message === "onboarding_failure_state_persistence_failed"
  ) {
    return "unexpected_error" as const;
  }
  if (error instanceof Error && error.message === "membership_exists_by_auth") {
    return "membership_exists" as const;
  }
  if (errorMessage(error).includes("admin_management_restricted_to_owner")) {
    return "admin_management_restricted" as const;
  }
  if (error instanceof AuthEmailRateLimitError) {
    return "email_send_cooldown" as const;
  }
  return "delivery_failed" as const;
}

function errorMessage(error: unknown) {
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object" && "message" in error) {
    return String((error as { message: unknown }).message ?? "");
  }
  return String(error ?? "");
}

/**
 * True only for the orphan state an interrupted onboarding attempt leaves.
 *
 * Routine identity resolution stays membership-based: it reads the membership
 * table, never the Auth directory. This predicate is the single gate that
 * opens the directory lookup, and it requires an invitation that is still open,
 * still carries no Auth identity, and never reached a delivered state -- so a
 * normal resend can never trigger a global scan.
 */
export function invitationNeedsAuthIdentityRecovery(
  invitation: Pick<
    ChoirInvitation,
    | "accepted_at"
    | "auth_user_id"
    | "cancelled_at"
    | "delivery_status"
    | "onboarding_method"
  >,
) {
  return invitation.auth_user_id === null &&
    invitation.accepted_at === null &&
    invitation.cancelled_at === null &&
    (invitation.delivery_status === "preparing" ||
      invitation.delivery_status === "failed") &&
    (invitation.onboarding_method === "admin_invite" ||
      invitation.onboarding_method === "admin_created");
}

export async function resolveInvitationAuthUser(
  operations: Pick<AuthIdentityOperations, "findUserByEmail" | "findUserById">
    & Partial<Pick<AuthIdentityOperations, "findUserInAuthDirectory">>,
  persistedAuthUserId: string | null,
  invitationEmail: string,
) {
  try {
    const user = persistedAuthUserId
      ? await operations.findUserById(persistedAuthUserId, invitationEmail)
      // The membership-derived lookup is authoritative whenever it answers.
      // Only when the invitation carries no identity and no membership exists
      // -- exactly the orphan a failed first attempt leaves -- does the
      // directory get consulted, and only for this invitation's own address.
      : await operations.findUserByEmail(invitationEmail)
        ?? await operations.findUserInAuthDirectory?.(invitationEmail)
        ?? null;
    return user ? validateOnboardingAuthUser(user, invitationEmail) : null;
  } catch (error) {
    if (error instanceof InvitationAuthIdentityError) throw error;
    throw new InvitationAuthIdentityError(
      "invitation_auth_identity_lookup_failed",
      error,
    );
  }
}

export function requireSingleMutation<T>(
  data: T | null,
  error: unknown,
  message: string,
) {
  if (error || !data) {
    throw error ?? new Error(message);
  }

  return data;
}

/**
 * Membership state is written exclusively through the control-plane RPCs.
 *
 * `service_role` holds SELECT and nothing else on
 * `public.organization_memberships`, so this runs on the acting
 * administrator's request client, whose JWT the SECURITY DEFINER function
 * re-authorizes against the organization before touching a row.
 */
export async function persistMembershipDeliveryFailure(
  client: OnboardingControlPlaneClient,
  invitationId: string,
  authUserId: string,
) {
  const { data, error } = await client
    .rpc("apply_ensemble_onboarding_membership_state", {
      target_invitation_id: invitationId,
      target_auth_user_id: authUserId,
      target_transition: "delivery_failed",
    })
    .single();

  return requireSingleMutation(
    data,
    error,
    "Membership delivery failure was not persisted.",
  );
}

/**
 * With signup disabled, GoTrue treats an unconfirmed invitee as a signup
 * during OTP delivery. The Admin invite API can resend the invitation to
 * that same unconfirmed identity. Never adopt a replacement identity.
 */
export async function resendUnconfirmedInvitation(
  expected: OnboardingAuthUser,
  email: string,
  invite: AuthIdentityOperations["inviteUser"],
) {
  const prior = validateOnboardingAuthUser(expected, email);
  if (prior.emailConfirmedAt) {
    throw new InvitationAuthIdentityError("invitation_auth_identity_mismatch");
  }
  const returned = validateOnboardingAuthUser(await invite(), email);
  if (returned.id !== prior.id) {
    throw new InvitationAuthIdentityError("invitation_auth_identity_mismatch");
  }
}

export async function acquireInvitationAuthUser({
  invitationEmail,
  createUser,
  inviteUser,
  onboardingMethod,
  recoverExistingUser,
  resolveUser,
}: {
  invitationEmail: string;
  createUser: AuthIdentityOperations["createUser"];
  inviteUser: AuthIdentityOperations["inviteUser"];
  onboardingMethod: "admin_invite" | "admin_created";
  /**
   * Directory lookup for an address GoTrue says it already knows.
   *
   * Only consulted after a create/invite has been refused with "this address
   * already has an identity", so the normal path for a genuinely new invitee
   * never pays for a directory scan, and the lookup only ever runs for the one
   * address this attempt is already authorized to onboard.
   */
  recoverExistingUser?: () => Promise<OnboardingAuthUser | null>;
  resolveUser: () => Promise<OnboardingAuthUser | null>;
}) {
  const existingUser = await resolveUser();
  if (existingUser) {
    return {
      authSideOutcome: "existing_identity" as const,
      createdNow: false,
      user: validateOnboardingAuthUser(existingUser, invitationEmail),
    };
  }

  let returnedUser: OnboardingAuthUser | null;
  try {
    returnedUser = onboardingMethod === "admin_invite"
      ? await inviteUser()
      : await createUser();
  } catch (error) {
    // Removal can leave an Auth account without a membership until
    // reconciliation runs. A matching invitation can reuse that account.
    if (!recoverExistingUser || !isAuthEmailExistsError(error)) {
      throw error;
    }

    const recovered = await recoverExistingUser();
    if (!recovered) {
      throw error;
    }

    return {
      authSideOutcome: "existing_identity" as const,
      createdNow: false,
      user: validateOnboardingAuthUser(recovered, invitationEmail),
    };
  }

  if (!returnedUser) {
    throw new InvitationAuthIdentityError(
      "invitation_auth_identity_missing",
    );
  }

  return {
    authSideOutcome: onboardingMethod === "admin_invite"
      ? "invitation_requested" as const
      : "auth_user_created" as const,
    createdNow: true,
    user: validateOnboardingAuthUser(returnedUser, invitationEmail),
  };
}

export type AdminOnboardingFlowDependencies = Readonly<{
  activateDirectMembership: (
    authUserId: string,
    setupStatus: "ready" | "setup_required",
  ) => Promise<void>;
  createOnboardingRecord: (
    validatedUser: OnboardingAuthUser,
  ) => Promise<ChoirInvitation>;
  ensureMembership: (
    user: OnboardingAuthUser,
    allowExistingMembership: boolean,
  ) => Promise<OrganizationMembership>;
  linkAuthIdentity: (
    invitation: ChoirInvitation,
    authUserId: string,
    deliveryKind: InvitationDeliveryKind,
  ) => Promise<void>;
  markDeliveryFailure: (
    invitation: ChoirInvitation,
    error: unknown,
    authUserId: string,
    deliveryKind: InvitationDeliveryKind,
  ) => Promise<void>;
  markDeliverySent: (
    invitation: ChoirInvitation,
    authUserId: string,
    deliveryKind: InvitationDeliveryKind,
    requiresPasswordSetup: boolean,
    accepted: boolean,
  ) => Promise<void>;
  markDirectMembershipCreated: (
    invitation: ChoirInvitation,
    authUserId: string,
    deliveryKind: InvitationDeliveryKind,
    requiresPasswordSetup: boolean,
  ) => Promise<void>;
  markMembershipDeliveryFailure: (authUserId: string) => Promise<void>;
  /**
   * Hands an Auth identity this attempt created, and then stranded, to the
   * global orphan-evaluation queue.
   *
   * Optional because it is a reconciliation hint rather than part of the
   * onboarding contract: the flow's success and its error message are identical
   * with or without it, and a deployment that has not wired it simply leaves the
   * orphan for a later reconciliation pass to find.
   */
  recordOrphanedAuthIdentity?: (authUserId: string) => Promise<void>;
  sendMagicLink: (invitation: ChoirInvitation) => Promise<void>;
  sendRecoveryLink: () => Promise<void>;
  updateInvitedMembership: (authUserId: string) => Promise<void>;
}>;

export async function executeAdminOnboardingProductionFlow({
  allowExistingMembership = false,
  auth,
  dependencies,
  input,
  mode,
}: {
  /**
   * Whether this attempt is expected to land on a membership row that already
   * exists.
   *
   * False for ordinary onboarding, where an existing row means the address is
   * already taken. True only for the one case the caller has verified: a
   * re-invitation of someone this organization previously rejected, whose row
   * is retained by design and is moved back into a pending onboarding state.
   */
  allowExistingMembership?: boolean;
  auth: Pick<
    AuthIdentityOperations,
    "createUser" | "inviteUser"
  > & Readonly<{
    recoverExistingUser?: () => Promise<OnboardingAuthUser | null>;
    resolveUser: () => Promise<OnboardingAuthUser | null>;
  }>;
  dependencies: AdminOnboardingFlowDependencies;
  input: AdminOnboardingInput;
  mode: AdminOnboardingMode;
}) {
  const onboardingMethod = mode === "invite" ? "admin_invite" : "admin_created";
  let authSideOutcome: OnboardingAuthSideOutcome = "none";
  const acquired = await acquireInvitationAuthUser({
    invitationEmail: input.email,
    onboardingMethod,
    resolveUser: auth.resolveUser,
    recoverExistingUser: auth.recoverExistingUser,
    inviteUser: auth.inviteUser,
    createUser: auth.createUser,
  });
  authSideOutcome = acquired.authSideOutcome;

  // This is the first application-database mutation. Auth may already have
  // created or invited a user, but its returned identity is validated above.
  let invitation: ChoirInvitation;
  try {
    invitation = await dependencies.createOnboardingRecord(acquired.user);
  } catch (error) {
    // Only reconcile accounts created by this failed attempt. Existing
    // accounts may still have an invitation or a concurrent setup in flight.
    //
    // Best-effort and deliberately silent. The administrator's error is about
    // the organization's record, not about a global identity they are not
    // permitted to know the fate of, and the enqueue is a hint the
    // reconciliation can also reach on its own.
    if (acquired.createdNow && dependencies.recordOrphanedAuthIdentity) {
      try {
        await dependencies.recordOrphanedAuthIdentity(acquired.user.id);
      } catch {
        // Intentionally ignored.
      }
    }

    throw new OnboardingRecordPersistenceError(
      authSideOutcome,
      error,
    );
  }
  const needsSetup = acquired.createdNow || !acquired.user.emailConfirmedAt;
  let deliveryKind: InvitationDeliveryKind = needsSetup
    ? mode === "invite" ? "invite" : "recovery"
    : "magiclink";

  try {
    // The Auth identity is recorded on the invitation before anything else is
    // attempted. Every later step can fail, and without this link a failure
    // strands a real Auth user that nothing in the application points at --
    // which is what left earlier attempts unrecoverable.
    await dependencies.linkAuthIdentity(
      invitation,
      acquired.user.id,
      deliveryKind,
    );

    if (mode === "invite") {
      const requiresPasswordSetup = !acquired.user.emailConfirmedAt;
      await dependencies.ensureMembership(acquired.user, allowExistingMembership);
      // A membership the previous step created already carries the invited
      // state. A retained one -- the re-invitation of someone this
      // organization rejected -- does not, and has to be moved back into a
      // pending onboarding state explicitly.
      if (acquired.createdNow || allowExistingMembership) {
        await dependencies.updateInvitedMembership(acquired.user.id);
      }
      if (!acquired.createdNow) {
        if (requiresPasswordSetup) {
          await resendUnconfirmedInvitation(acquired.user, input.email, auth.inviteUser);
        } else {
          await dependencies.sendMagicLink(invitation);
        }
      }
      await dependencies.markDeliverySent(
        invitation,
        acquired.user.id,
        deliveryKind,
        requiresPasswordSetup,
        false,
      );
    } else {
      const requiresPasswordSetup = needsSetup;
      await dependencies.ensureMembership(acquired.user, allowExistingMembership);
      await dependencies.activateDirectMembership(
        acquired.user.id,
        requiresPasswordSetup ? "setup_required" : "ready",
      );
      await dependencies.markDirectMembershipCreated(
        invitation,
        acquired.user.id,
        deliveryKind,
        requiresPasswordSetup,
      );
      if (requiresPasswordSetup) {
        await dependencies.sendRecoveryLink();
        deliveryKind = "recovery";
      } else {
        await dependencies.sendMagicLink(invitation);
        deliveryKind = "magiclink";
      }
      await dependencies.markDeliverySent(
        invitation,
        acquired.user.id,
        deliveryKind,
        requiresPasswordSetup,
        true,
      );
    }
  } catch (error) {
    // A cooldown rejection means nothing was actually attempted this time:
    // the auth user/invitation/membership rows already reflect their prior,
    // still-accurate state. Recording it as a delivery failure (and bumping
    // retry_count) would be misleading and is exactly the "recreate/mutate
    // state solely because of the cooldown" outcome this flow must avoid, so
    // it is rethrown as-is and left for the caller to surface as a distinct,
    // retry-soon condition instead.
    if (error instanceof AuthEmailRateLimitError) {
      throw error;
    }

    // Failure bookkeeping targets two independent rows, so it is attempted
    // per target rather than under one shared catch. The membership side is
    // best effort -- there may not even be a membership yet -- and must never
    // stop the invitation from leaving "preparing", which is the state that
    // previously made a failed attempt invisible in the Admin UI.
    if (mode !== "invite") {
      try {
        await dependencies.markMembershipDeliveryFailure(acquired.user.id);
      } catch {
        // Recorded through the invitation's delivery_error below instead.
      }
    }

    try {
      await dependencies.markDeliveryFailure(
        invitation,
        error,
        acquired.user.id,
        deliveryKind,
      );
    } catch (persistenceError) {
      throw new Error("onboarding_failure_state_persistence_failed", {
        cause: persistenceError,
      });
    }
    throw error;
  }

  return { ...acquired, invitation };
}

export async function executeInvitationResendAttempt({
  attempt,
  persistFailure,
  persistSuccess,
  shouldPersistFailure = () => true,
}: {
  attempt: () => Promise<void>;
  persistFailure: (error: unknown) => Promise<void>;
  persistSuccess: () => Promise<void>;
  shouldPersistFailure?: (error: unknown) => boolean;
}) {
  try {
    await attempt();
    await persistSuccess();
  } catch (error) {
    if (shouldPersistFailure(error)) {
      await persistFailure(error);
    }
    throw error;
  }
}

export class MemberOnboardingRepository {
  readonly organizationId: string;
  readonly actorUserId: string;
  readonly database = createPrivilegedDatabaseClient();

  constructor(readonly choirContext: ChoirContext) {
    if (
      choirContext.status !== "active" ||
      !["owner", "admin"].includes(choirContext.role)
    ) {
      throw new Error("A validated choir administrator context is required.");
    }

    this.organizationId = choirContext.organizationId;
    this.actorUserId = choirContext.userId;
    Object.freeze(this);
  }

  async resolveExactAuthUserByEmail(
    email: string,
    findUserById: (
      userId: string,
      invitationEmail: string,
    ) => Promise<OnboardingAuthUser>,
  ) {
    const normalizedEmail = normalizeEmail(email);
    if (!normalizedEmail || normalizedEmail !== email) {
      throw new InvitationAuthIdentityError(
        "invitation_auth_identity_mismatch",
      );
    }

    const { data, error } = await this.database
      .from("organization_memberships")
      .select("user_id, email_normalized")
      .eq("email_normalized", normalizedEmail);

    if (error) {
      throw new InvitationAuthIdentityError(
        "invitation_auth_identity_lookup_failed",
        error,
      );
    }

    const userIds = [
      ...new Set(
        (data ?? [])
          .filter((row) => row.email_normalized === normalizedEmail)
          .map((row) => row.user_id),
      ),
    ];

    if (userIds.length > 1) {
      throw new InvitationAuthIdentityError(
        "invitation_auth_identity_ambiguous",
      );
    }

    return userIds[0]
      ? findUserById(userIds[0], normalizedEmail)
      : null;
  }
}

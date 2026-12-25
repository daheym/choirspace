"use server";

import { revalidatePath as nextRevalidatePath } from "next/cache";
import { redirect as nextRedirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import {
  requireAdminMutationContext as requireAdmin,
  resolveAdminMutationPath,
} from "@/lib/actions/admin-mutation-context";
import { enqueueOrphanedAuthIdentity } from "@/lib/privileged/auth-identity-evaluation";
import {
  MemberOnboardingRepository,
  OnboardingRecordPersistenceError,
  acquireInvitationAuthUser,
  executeAdminOnboardingProductionFlow,
  executeInvitationResendAttempt,
  invitationNeedsAuthIdentityRecovery,
  onboardingFlowMessageKey,
  onboardingPersistenceMessageKey,
  persistMembershipDeliveryFailure,
  requireSingleMutation,
  resolveInvitationAuthUser,
  resendUnconfirmedInvitation,
} from "@/lib/privileged/member-onboarding-repository";
import {
  adminFeedbackUrl,
  adminLifecycleFeedbackKey,
} from "@/lib/admin-feedback";
import {
  ADMIN_ONBOARDING_RATE_LIMIT,
  ADMIN_ONBOARDING_RATE_WINDOW_MINUTES,
  ensembleAssignmentsRpcPayload,
  invitationExpiresAt,
  invitationIsExpired,
  onboardingMethodForMode,
  parseAdminOnboardingInput,
  safeDeliveryError,
  type AdminOnboardingInput,
  type AdminOnboardingMode,
  type MemberOnboardingActionState,
  type OnboardingValidationError,
} from "@/lib/member-onboarding";
import { AuthEmailRateLimitError } from "@/lib/supabase/auth-email-errors";
import { getSiteUrl } from "@/lib/supabase/config";
import {
  InvitationAuthIdentityError,
  createOnboardingAuthUser,
  findOnboardingAuthUserByEmail,
  findOnboardingAuthUserById,
  inviteOnboardingAuthUser,
  sendOnboardingMagicLink,
  sendOnboardingRecoveryLink,
  type OnboardingAuthUser,
} from "@/lib/supabase/privileged-client";
import type {
  ChoirInvitation,
  InvitationDeliveryKind,
  OrganizationMembership,
} from "@/types/database";

type ServiceClient = MemberOnboardingRepository["database"];
type AdminSupabase = Awaited<ReturnType<typeof requireAdmin>>["supabase"];
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

const revalidatePath: typeof nextRevalidatePath = (path, type) =>
  nextRevalidatePath(resolveAdminMutationPath(path), type);
const redirect: typeof nextRedirect = (path, type) =>
  nextRedirect(resolveAdminMutationPath(path), type);

function requiredInvitationId(formData: FormData) {
  const invitationId = String(formData.get("invitation_id") ?? "").trim();
  if (!uuidPattern.test(invitationId)) {
    throw new Error("The invitation is not available.");
  }
  return invitationId;
}

async function requireExactInvitation(
  supabase: AdminSupabase,
  invitationId: string,
) {
  const { data, error } = await supabase
    .from("choir_invitations")
    .select("*")
    .eq("id", invitationId)
    .maybeSingle();
  if (error || !data) {
    throw new Error("The invitation is not available.");
  }
  return data as ChoirInvitation;
}

async function assertAdminRoleManagementPreflight(
  supabase: AdminSupabase,
  organizationId: string,
  actorRole: string,
  targetRole: AdminOnboardingInput["role"],
) {
  if (targetRole !== "admin" || actorRole === "owner") return;

  const { data, error } = await supabase
    .from("choir")
    .select("id, admins_can_manage_admins")
    .eq("id", organizationId)
    .single();

  if (error || !data || data.id !== organizationId) {
    throw error ?? new Error("The organization governance setting is unavailable.");
  }
  if (!data.admins_can_manage_admins) {
    throw new Error("admin_management_restricted_to_owner");
  }
}

async function translatedError(code: string) {
  const t = await getTranslations("admin.memberOnboarding.messages");
  return {
    status: "error" as const,
    message: t.has(code) ? t(code) : t("unexpected_error"),
  };
}

async function findOrganizationMembership(
  service: ServiceClient,
  email: string,
) {
  const { data, error } = await service
    .from("organization_memberships")
    .select("*")
    .eq("email_normalized", email)
    .maybeSingle();

  if (error) {
    throw error;
  }

  return data as OrganizationMembership | null;
}

async function activeInvitationForEmail(
  service: ServiceClient,
  email: string,
) {
  const { data, error } = await service
    .from("choir_invitations")
    .select("*")
    .eq("email_normalized", email)
    .is("accepted_at", null)
    .is("cancelled_at", null)
    .maybeSingle();

  if (error) {
    throw error;
  }

  return data as ChoirInvitation | null;
}

async function enforceRateLimit(
  service: ServiceClient,
  adminId: string,
) {
  const since = new Date(
    Date.now() - ADMIN_ONBOARDING_RATE_WINDOW_MINUTES * 60 * 1000,
  ).toISOString();
  const { count, error } = await service
    .from("choir_invitations")
    .select("id", { count: "exact", head: true })
    .eq("invited_by", adminId)
    .gte("created_at", since);

  if (error) {
    throw error;
  }

  return (count ?? 0) < ADMIN_ONBOARDING_RATE_LIMIT;
}

async function createOnboardingRecord(
  supabase: AdminSupabase,
  invitationId: string,
  mode: AdminOnboardingMode,
  input: AdminOnboardingInput,
) {
  const { data, error } = await supabase
    .rpc("create_ensemble_aware_organization_invitation", {
      target_invitation_id: invitationId,
      target_email_normalized: input.email,
      target_display_name: input.displayName ?? input.email.split("@", 1)[0],
      target_role: input.role,
      target_ensemble_assignments: ensembleAssignmentsRpcPayload(
        input.ensembleAssignments,
      ),
      target_guest_can_view_sheet_music: input.guestCanViewSheetMusic,
      target_guest_access_expires_at: input.guestAccessExpiresAt,
      target_onboarding_method: onboardingMethodForMode(mode),
      target_expires_at: invitationExpiresAt(),
    })
    .single();

  if (error) {
    throw error;
  }

  return data as ChoirInvitation;
}

async function markDeliveryFailure(
  service: ServiceClient,
  invitationId: string,
  error: unknown,
  authUserId?: string,
  deliveryKind?: InvitationDeliveryKind,
) {
  const { data, error: persistenceError } = await service
    .from("choir_invitations")
    .update({
      auth_user_id: authUserId,
      delivery_kind: deliveryKind,
      delivery_status: "failed",
      delivery_error: safeDeliveryError(error),
    })
    .eq("id", invitationId)
    .select("id")
    .single();

  requireSingleMutation(
    data,
    persistenceError,
    "Invitation delivery failure was not persisted.",
  );
}

/**
 * Records the Auth identity on the invitation before any delivery is attempted.
 *
 * Everything after identity acquisition can fail. If the link is only written
 * on success, a failure leaves a real Auth user that no invitation references,
 * and the retry path has nothing to rediscover -- it calls `createUser` again
 * and collides with `email_exists` forever.
 */
async function linkInvitationAuthIdentity(
  service: ServiceClient,
  invitationId: string,
  authUserId: string,
  deliveryKind: InvitationDeliveryKind,
) {
  const { data, error } = await service
    .from("choir_invitations")
    .update({ auth_user_id: authUserId, delivery_kind: deliveryKind })
    .eq("id", invitationId)
    .select("id")
    .single();

  requireSingleMutation(
    data,
    error,
    "The invitation Auth identity was not persisted.",
  );
}

async function markDeliverySent(
  service: ServiceClient,
  invitationId: string,
  authUserId: string,
  deliveryKind: InvitationDeliveryKind,
  requiresPasswordSetup: boolean,
  accepted = false,
) {
  const now = new Date().toISOString();
  const { data, error } = await service
    .from("choir_invitations")
    .update({
      auth_user_id: authUserId,
      delivery_kind: deliveryKind,
      delivery_status: "sent",
      delivery_error: null,
      requires_password_setup: requiresPasswordSetup,
      last_sent_at: now,
      expires_at: invitationExpiresAt(),
      accepted_at: accepted ? now : null,
    })
    .eq("id", invitationId)
    .select("id")
    .single();

  requireSingleMutation(
    data,
    error,
    "Invitation delivery state was not persisted.",
  );
}

async function markDirectMembershipCreated(
  service: ServiceClient,
  invitationId: string,
  authUserId: string,
  deliveryKind: InvitationDeliveryKind,
  requiresPasswordSetup: boolean,
) {
  const { data, error } = await service
    .from("choir_invitations")
    .update({
      auth_user_id: authUserId,
      delivery_kind: deliveryKind,
      requires_password_setup: requiresPasswordSetup,
      accepted_at: new Date().toISOString(),
    })
    .eq("id", invitationId)
    .select("id")
    .single();

  requireSingleMutation(
    data,
    error,
    "Direct membership state was not persisted.",
  );
}

// Membership rows are never written through the service client. `service_role`
// is SELECT-only on public.organization_memberships since the Phase 3 choir
// isolation work; the writes below go through the control-plane transitions,
// which re-authorize the acting administrator inside the database.
function rethrowMembershipTransitionError(error: unknown): never {
  const message = error instanceof Error
    ? error.message
    : typeof error === "object" && error && "message" in error
      ? String((error as { message: unknown }).message)
      : "";

  // The database is the authority on this condition; the message key it maps
  // to is the same one the pre-flight duplicate check produces.
  if (message.includes("membership_exists_by_auth")) {
    throw new Error("membership_exists_by_auth");
  }

  throw error;
}

async function ensureMembershipForExistingAuthUser(
  supabase: AdminSupabase,
  invitationId: string,
  user: OnboardingAuthUser,
  input: AdminOnboardingInput,
  mode: AdminOnboardingMode,
  allowExistingMembership = false,
) {
  const { data, error } = await supabase
    .rpc("ensure_ensemble_onboarding_membership", {
      target_invitation_id: invitationId,
      target_auth_user_id: user.id,
      target_email_normalized: input.email,
      target_display_name: input.displayName,
      target_onboarding_method: onboardingMethodForMode(mode),
      target_allow_existing: allowExistingMembership,
    })
    .single();

  if (error || !data) {
    rethrowMembershipTransitionError(
      error ?? new Error("The onboarding membership could not be created."),
    );
  }

  return {
    id: data.membership_id,
    user_id: user.id,
    email_normalized: input.email,
    status: data.membership_status,
    account_setup_status: data.membership_account_setup_status,
  } as OrganizationMembership;
}

async function updateInvitedMembership(
  supabase: AdminSupabase,
  invitationId: string,
  authUserId: string,
  input: AdminOnboardingInput,
) {
  const { data, error } = await supabase
    .rpc("apply_ensemble_onboarding_membership_state", {
      target_invitation_id: invitationId,
      target_auth_user_id: authUserId,
      target_transition: "invited",
      target_display_name: input.displayName,
    })
    .single();

  if (error || !data) {
    throw error ?? new Error("The invited membership could not be linked.");
  }
}

async function activateDirectMembership(
  supabase: AdminSupabase,
  invitationId: string,
  authUserId: string,
  input: AdminOnboardingInput,
  setupStatus: "ready" | "setup_required",
) {
  const { data, error } = await supabase
    .rpc("apply_ensemble_onboarding_membership_state", {
      target_invitation_id: invitationId,
      target_auth_user_id: authUserId,
      target_transition: "activated",
      target_display_name: input.displayName,
      target_account_setup_status: setupStatus,
    })
    .single();

  if (error || !data) {
    throw error ?? new Error("The direct-created membership could not be linked.");
  }
}

async function sendExistingUserMagicLink(
  email: string,
  redirectTo: string,
) {
  await sendOnboardingMagicLink({ email, redirectTo });
}

function invitationRedirectUrl(siteUrl: string, invitationId: string) {
  const redirectUrl = new URL("/auth/invitation", siteUrl);
  redirectUrl.searchParams.set("invitation", invitationId);
  return redirectUrl.toString();
}

async function runAdminOnboarding(
  mode: AdminOnboardingMode,
  formData: FormData,
  returnResult = false,
): Promise<MemberOnboardingActionState> {
  const { supabase, choirContext } = await requireAdmin(
    "membership_administration",
  );
  const parsed = parseAdminOnboardingInput(mode, formData);
  if (!parsed.data) {
    return translatedError(parsed.error as OnboardingValidationError);
  }

  if (
    mode !== "invite" &&
    String(formData.get("setup_method") ?? "secure_link") !== "secure_link"
  ) {
    return translatedError("unsupported_setup_method");
  }

  const organizationId = choirContext.organizationId;
  const input = parsed.data;
  try {
    await assertAdminRoleManagementPreflight(
      supabase,
      organizationId,
      choirContext.role,
      input.role,
    );
  } catch (error) {
    return onboardingFlowMessageKey(error) === "admin_management_restricted"
      ? translatedError("admin_management_restricted")
      : translatedError("lookup_failed");
  }

  let siteUrl: string | undefined;
  try {
    siteUrl = getSiteUrl();
  } catch {
    return translatedError("site_url_missing");
  }
  if (!siteUrl) {
    return translatedError("site_url_missing");
  }

  let repository: MemberOnboardingRepository;
  try {
    repository = new MemberOnboardingRepository(choirContext);
  } catch {
    return translatedError("server_auth_not_configured");
  }

  // A membership this organization previously rejected is the one existing row
  // a new invitation may address. The relationship was refused, not
  // established, so re-inviting is fresh onboarding rather than a reversal --
  // the row is moved back to pending and its stale refusal bookkeeping is
  // cleared by the control-plane transition. Someone who was *removed* leaves
  // no row at all, so that case needs nothing here.
  let reinvitingRejectedMembership = false;

  try {
    const service = repository.database;
    const [existingMembership, existingInvitation, withinRateLimit] =
      await Promise.all([
        findOrganizationMembership(service, input.email),
        activeInvitationForEmail(service, input.email),
        enforceRateLimit(service, choirContext.userId),
      ]);

    reinvitingRejectedMembership = mode === "invite" &&
      existingMembership?.status === "rejected";

    if (existingMembership && !reinvitingRejectedMembership) {
      return translatedError(
        existingMembership.status === "inactive"
          ? "membership_inactive"
          : "membership_exists",
      );
    }

    if (existingInvitation) {
      return translatedError(
        invitationIsExpired(existingInvitation)
          ? "invitation_expired_resend"
          : "invitation_exists",
      );
    }

    if (!withinRateLimit) {
      return translatedError("rate_limited");
    }
  } catch {
    return translatedError("lookup_failed");
  }

  const service = repository.database;
  const invitationId = crypto.randomUUID();
  try {
    await executeAdminOnboardingProductionFlow({
      mode,
      input,
      allowExistingMembership: reinvitingRejectedMembership,
      auth: {
        resolveUser: () => repository.resolveExactAuthUserByEmail(
          input.email,
          findOnboardingAuthUserById,
        ),
        // Re-invitations can arrive after membership removal while the
        // previous Auth account still exists. Reuse it on a duplicate email.
        recoverExistingUser: () => findOnboardingAuthUserByEmail(input.email),
        inviteUser: () => {
          if (mode !== "invite") {
            throw new Error("Invitation acquisition method mismatch.");
          }
          return inviteOnboardingAuthUser({
            email: input.email,
            displayName: input.displayName,
            redirectTo: invitationRedirectUrl(siteUrl, invitationId),
          });
        },
        createUser: () => {
          if (mode === "invite") {
            throw new Error("Creation acquisition method mismatch.");
          }
          return createOnboardingAuthUser({
            email: input.email,
            displayName: input.displayName,
          });
        },
      },
      dependencies: {
        createOnboardingRecord: () => createOnboardingRecord(
          supabase,
          invitationId,
          mode,
          input,
        ),
        // Reconciliation hint only. It enqueues an evaluation and can delete
        // nothing; the database refuses to record an identity that still holds
        // a membership or an open invitation, and the administrator's result is
        // identical whether or not this runs.
        recordOrphanedAuthIdentity: async (authUserId) => {
          await enqueueOrphanedAuthIdentity(authUserId);
        },
        ensureMembership: (authUser, allowExistingMembership) =>
          ensureMembershipForExistingAuthUser(
            supabase,
            invitationId,
            authUser,
            input,
            mode,
            allowExistingMembership,
          ),
        linkAuthIdentity: (invitation, authUserId, deliveryKind) =>
          linkInvitationAuthIdentity(
            service,
            invitation.id,
            authUserId,
            deliveryKind,
          ),
        updateInvitedMembership: (authUserId) =>
          updateInvitedMembership(
            supabase,
            invitationId,
            authUserId,
            input,
          ),
        activateDirectMembership: (authUserId, setupStatus) =>
          activateDirectMembership(
            supabase,
            invitationId,
            authUserId,
            input,
            setupStatus,
          ),
        markDirectMembershipCreated: (
          invitation,
          authUserId,
          deliveryKind,
          requiresPasswordSetup,
        ) => markDirectMembershipCreated(
          service,
          invitation.id,
          authUserId,
          deliveryKind,
          requiresPasswordSetup,
        ),
        sendMagicLink: (invitation) =>
          sendExistingUserMagicLink(
            input.email,
            invitationRedirectUrl(siteUrl, invitation.id),
          ),
        sendRecoveryLink: () =>
          sendOnboardingRecoveryLink({
            email: input.email,
            redirectTo: new URL("/auth/recovery-redirect", siteUrl).toString(),
          }),
        markMembershipDeliveryFailure: async (authUserId) => {
          await persistMembershipDeliveryFailure(
            supabase,
            invitationId,
            authUserId,
          );
        },
        markDeliverySent: (
          invitation,
          authUserId,
          deliveryKind,
          requiresPasswordSetup,
          accepted,
        ) => markDeliverySent(
          service,
          invitation.id,
          authUserId,
          deliveryKind,
          requiresPasswordSetup,
          accepted,
        ),
        markDeliveryFailure: (
          invitation,
          error,
          authUserId,
          deliveryKind,
        ) => markDeliveryFailure(
          service,
          invitation.id,
          error,
          authUserId,
          deliveryKind,
        ),
      },
    });
  } catch (error) {
    if (error instanceof OnboardingRecordPersistenceError) {
      const persistenceMessage = safeDeliveryError(error.cause);
      return translatedError(
        persistenceMessage.includes("duplicate key")
          ? "invitation_exists"
          : persistenceMessage.includes("rate limit")
            ? "rate_limited"
            : onboardingPersistenceMessageKey(error),
      );
    }

    return translatedError(onboardingFlowMessageKey(error));
  }

  revalidatePath("/");
  revalidatePath("admin:");
  revalidatePath("admin:/members");
  if (returnResult) return { status: "idle" };
  redirect(
    `admin:/members?feedback=${
      mode === "invite"
        ? "member_invited"
        : mode === "create_guest"
          ? "guest_created"
          : "member_created"
    }`,
  );
}

export async function inviteMemberAction(
  _state: MemberOnboardingActionState,
  formData: FormData,
) {
  return runAdminOnboarding("invite", formData);
}

export async function createMemberUserAction(
  _state: MemberOnboardingActionState,
  formData: FormData,
) {
  return runAdminOnboarding("create_user", formData);
}

export async function createGuestUserAction(
  _state: MemberOnboardingActionState,
  formData: FormData,
) {
  return runAdminOnboarding("create_guest", formData);
}

async function runInvitationResend(formData: FormData) {
  const { supabase, choirContext } = await requireAdmin(
    "membership_administration",
  );
  const invitationId = requiredInvitationId(formData);
  const repository = new MemberOnboardingRepository(choirContext);
  const service = repository.database;
  const { data, error } = await service
    .from("choir_invitations")
    .select("*")
    .eq("id", invitationId)
    .maybeSingle();

  if (error || !data || data.cancelled_at) {
    return adminFeedbackUrl("admin:/members", "invitation_resend_failed");
  }

  // Acceptance grants membership, while choosing a password can happen later.
  // Resume either onboarding method only while its active setup is unfinished.
  let acceptedSetupMembership: Awaited<
    ReturnType<typeof findOrganizationMembership>
  > = null;
  if (data.accepted_at) {
    acceptedSetupMembership = await findOrganizationMembership(
      service,
      data.email_normalized,
    );
  }
  if (
    data.accepted_at &&
    (
      !["admin_created", "admin_invite"].includes(data.onboarding_method) ||
      !acceptedSetupMembership ||
      acceptedSetupMembership.role === "owner" ||
      acceptedSetupMembership.user_id !== data.auth_user_id ||
      acceptedSetupMembership.status !== "active" ||
      !["setup_required", "delivery_failed"].includes(
        acceptedSetupMembership.account_setup_status,
      )
    )
  ) {
    return adminFeedbackUrl("admin:/members", "invitation_resend_accepted");
  }

  const invitation = data as ChoirInvitation;
  const { data: intendedAssignments, error: assignmentsError } = await service
    .from("choir_invitation_ensemble_assignments")
    .select("ensemble_id, voice_group_id")
    .eq("invitation_id", invitation.id)
    .order("ensemble_id", { ascending: true });
  if (assignmentsError) {
    return adminFeedbackUrl("admin:/members", "invitation_resend_failed");
  }
  try {
    await assertAdminRoleManagementPreflight(
      supabase,
      choirContext!.organizationId,
      choirContext!.role,
      invitation.intended_role,
    );
  } catch (governanceError) {
    return adminFeedbackUrl(
      "admin:/members",
      adminLifecycleFeedbackKey(governanceError),
    );
  }

  const siteUrl = getSiteUrl();
  if (!siteUrl) {
    return adminFeedbackUrl("admin:/members", "invitation_resend_failed");
  }

  if (invitation.accepted_at && acceptedSetupMembership) {
    if (acceptedSetupMembership.role === "owner") {
      return adminFeedbackUrl("admin:/members", "invitation_resend_accepted");
    }
    try {
      await assertAdminRoleManagementPreflight(
        supabase, choirContext!.organizationId, choirContext!.role,
        acceptedSetupMembership.role,
      );
      const authUser = await resolveInvitationAuthUser(
        { findUserById: findOnboardingAuthUserById,
          findUserByEmail: (email) => repository.resolveExactAuthUserByEmail(email, findOnboardingAuthUserById) },
        invitation.auth_user_id, invitation.email_normalized,
      );
      if (!authUser || authUser.id !== acceptedSetupMembership.user_id) {
        return adminFeedbackUrl("admin:/members", "invitation_resend_failed");
      }
      if (authUser.emailConfirmedAt) {
        await sendExistingUserMagicLink(invitation.email_normalized,
          invitationRedirectUrl(siteUrl, invitation.id));
      } else {
        await sendOnboardingRecoveryLink({
          email: invitation.email_normalized,
          redirectTo: new URL("/auth/recovery-redirect", siteUrl).toString(),
        });
      }
      // A continuation must never replay the invitation's old roles or ensemble
      // assignments, reopen acceptance, or downgrade a completed membership.
      const { data: updated, error: updateError } = await service
        .from("choir_invitations")
        .update({ last_sent_at: new Date().toISOString(), expires_at: invitationExpiresAt(),
          delivery_kind: authUser.emailConfirmedAt ? "magiclink" : "recovery",
          delivery_status: "sent", delivery_error: null,
          retry_count: invitation.retry_count + 1 })
        .eq("id", invitation.id)
        .select("id").single();
      requireSingleMutation(updated, updateError, "Setup link delivery was not recorded.");
    } catch (error) {
      return adminFeedbackUrl("admin:/members", error instanceof AuthEmailRateLimitError
        ? "invitation_resend_cooldown" : "invitation_resend_failed");
    }
    revalidatePath("admin:/members");
    return "admin:/members?feedback=invitation_resent";
  }

  const input: AdminOnboardingInput = {
    email: invitation.email_normalized,
    displayName: invitation.display_name,
    role: invitation.intended_role,
    ensembleAssignments: (intendedAssignments ?? []).map((assignment) => ({
      ensembleId: assignment.ensemble_id,
      voiceGroupId: assignment.voice_group_id,
    })),
    guestAccessExpiresAt: invitation.guest_access_expires_at,
    guestCanViewSheetMusic: invitation.guest_can_view_sheet_music,
  };
  let authUser: OnboardingAuthUser | null = null;
  let deliveryKind: InvitationDeliveryKind | undefined;

  try {
    await executeInvitationResendAttempt({
      attempt: async () => {
        const inviteUser = () => inviteOnboardingAuthUser({
          email: invitation.email_normalized,
          displayName: invitation.display_name,
          redirectTo: invitationRedirectUrl(siteUrl, invitation.id),
        });
        const acquired = await acquireInvitationAuthUser({
          invitationEmail: invitation.email_normalized,
          onboardingMethod: invitation.onboarding_method,
          resolveUser: () =>
            resolveInvitationAuthUser(
              {
                findUserByEmail: (email) =>
                  repository.resolveExactAuthUserByEmail(
                    email,
                    findOnboardingAuthUserById,
                  ),
                findUserById: findOnboardingAuthUserById,
                // Recovers the orphan an interrupted first attempt leaves
                // behind: a confirmed Auth identity with no membership and no
                // auth_user_id on this invitation. Reusing it is the only way
                // a retry can avoid colliding with its own earlier createUser.
                // Any other invitation state resolves membership-based only.
                findUserInAuthDirectory:
                  invitationNeedsAuthIdentityRecovery(invitation)
                    ? findOnboardingAuthUserByEmail
                    : undefined,
              },
              invitation.auth_user_id,
              invitation.email_normalized,
            ),
          inviteUser,
          createUser: () =>
            createOnboardingAuthUser({
              email: invitation.email_normalized,
              displayName: invitation.display_name,
            }),
        });
        authUser = acquired.user;

    // Whatever identity this attempt resolved or created is recorded on the
    // invitation immediately, so a failure below still leaves the retry path
    // able to find it instead of stranding another orphan.
    await linkInvitationAuthIdentity(
      service,
      invitation.id,
      authUser.id,
      invitation.delivery_kind
        ?? (invitation.onboarding_method === "admin_invite"
          ? "invite"
          : "recovery"),
    );

    if (invitation.onboarding_method === "admin_invite") {
      const requiresPasswordSetup = !authUser.emailConfirmedAt;

      if (acquired.createdNow) {
        deliveryKind = "invite";
      } else if (requiresPasswordSetup) {
        deliveryKind = "invite";
        await resendUnconfirmedInvitation(
          authUser, invitation.email_normalized, inviteUser,
        );
      } else {
        await sendExistingUserMagicLink(
          invitation.email_normalized,
          invitationRedirectUrl(siteUrl, invitation.id),
        );
        deliveryKind = "magiclink";
      }

      await ensureMembershipForExistingAuthUser(
        supabase,
        invitation.id,
        authUser,
        input,
        "invite",
        true,
      );
      await updateInvitedMembership(
        supabase,
        invitation.id,
        authUser.id,
        input,
      );
      await markDeliverySent(
        service,
        invitation.id,
        authUser.id,
        deliveryKind,
        requiresPasswordSetup,
      );
    } else {
      const existingMembership = acceptedSetupMembership ??
        await findOrganizationMembership(
          service,
          invitation.email_normalized,
        );
      await ensureMembershipForExistingAuthUser(
        supabase,
        invitation.id,
        authUser,
        input,
        invitation.intended_role === "guest" ? "create_guest" : "create_user",
        true,
      );

      const useRecoveryLink =
        acquired.createdNow ||
        !authUser.emailConfirmedAt ||
        (invitation.delivery_kind === "recovery" &&
          (existingMembership?.account_setup_status === "setup_required" ||
            existingMembership?.account_setup_status === "delivery_failed"));
      const requiresPasswordSetup =
        useRecoveryLink || invitation.requires_password_setup;

      await activateDirectMembership(
        supabase,
        invitation.id,
        authUser.id,
        input,
        requiresPasswordSetup ? "setup_required" : "ready",
      );
      await markDirectMembershipCreated(
        service,
        invitation.id,
        authUser.id,
        useRecoveryLink ? "recovery" : "magiclink",
        requiresPasswordSetup,
      );

      if (useRecoveryLink) {
        await sendOnboardingRecoveryLink({
          email: invitation.email_normalized,
          redirectTo: new URL("/auth/recovery-redirect", siteUrl).toString(),
        });
        deliveryKind = "recovery";
      } else {
        await sendExistingUserMagicLink(
          invitation.email_normalized,
          invitationRedirectUrl(siteUrl, invitation.id),
        );
        deliveryKind = "magiclink";
      }

      await markDeliverySent(
        service,
        invitation.id,
        authUser.id,
        deliveryKind,
        requiresPasswordSetup,
        true,
      );
    }

      },
      persistSuccess: async () => {
        const { data: retryData, error: updateError } = await service
          .from("choir_invitations")
          .update({ retry_count: invitation.retry_count + 1 })
          .eq("id", invitation.id)
          .select("id")
          .single();
        requireSingleMutation(
          retryData,
          updateError,
          "Invitation retry state was not persisted.",
        );
      },
      persistFailure: async (deliveryError) => {
        // Best effort, and deliberately not in the same try as the invitation
        // write below: a membership that does not exist yet (or cannot be
        // transitioned) must never be the reason the invitation stays stuck
        // in "preparing" with no visible error.
        if (invitation.onboarding_method === "admin_created" && authUser) {
          try {
            await persistMembershipDeliveryFailure(
              supabase,
              invitation.id,
              authUser.id,
            );
          } catch {
            // The invitation's delivery_error below is the durable record.
          }
        }
        await markDeliveryFailure(
          service,
          invitation.id,
          deliveryError,
          authUser?.id ?? invitation.auth_user_id ?? undefined,
          deliveryKind ?? invitation.delivery_kind ?? undefined,
        );
        const { data: retryData, error: retryError } = await service
          .from("choir_invitations")
          .update({ retry_count: invitation.retry_count + 1 })
          .eq("id", invitation.id)
          .select("id")
          .single();
        requireSingleMutation(
          retryData,
          retryError,
          "Invitation retry failure was not persisted.",
        );
      },
      shouldPersistFailure: (error) =>
        !(error instanceof InvitationAuthIdentityError) &&
        !(error instanceof AuthEmailRateLimitError),
    });
  } catch (error) {
    if (error instanceof AuthEmailRateLimitError) {
      return adminFeedbackUrl("admin:/members", "invitation_resend_cooldown");
    }
    return adminFeedbackUrl("admin:/members", "invitation_resend_failed");
  }

  revalidatePath("admin:/members");
  return "admin:/members?feedback=invitation_resent";
}

export async function cancelMemberInvitationAction(formData: FormData) {
  const { supabase } = await requireAdmin(
    "membership_administration",
  );
  const invitationId = requiredInvitationId(formData);
  const invitation = await requireExactInvitation(
    supabase,
    invitationId,
  );
  if (
    invitation.cancelled_at ||
    invitation.accepted_at ||
    invitation.onboarding_method !== "admin_invite"
  ) {
    redirect(adminFeedbackUrl("admin:/members", "member_action_stale"));
  }
  const { error } = await supabase.rpc("cancel_member_invitation", {
    target_invitation_id: invitationId,
    target_failed_record: false,
  });

  if (error) {
    redirect(adminFeedbackUrl("admin:/members", adminLifecycleFeedbackKey(error)));
  }

  revalidatePath("admin:/members");
  redirect("admin:/members?feedback=invitation_cancelled");
}

export async function deleteMemberInvitationAction(formData: FormData) {
  const { supabase } = await requireAdmin(
    "membership_administration",
  );
  const invitationId = requiredInvitationId(formData);
  const invitation = await requireExactInvitation(
    supabase,
    invitationId,
  );
  // `cancel_member_invitation` only ever matches an invitation that is neither
  // accepted nor cancelled, so an accepted one comes back as "not found" and
  // was reported as a stale row the admin should refresh away -- which never
  // helped, because the row is not stale. An accepted invitation is the record
  // of a real membership grant and is not removable here.
  if (
    invitation.cancelled_at ||
    invitation.accepted_at ||
    invitation.delivery_status !== "failed"
  ) {
    redirect(adminFeedbackUrl("admin:/members", "invitation_delete_failed"));
  }
  const { error } = await supabase.rpc("cancel_member_invitation", {
    target_invitation_id: invitationId,
    target_failed_record: true,
  });

  if (error) {
    redirect(adminFeedbackUrl("admin:/members", adminLifecycleFeedbackKey(error)));
  }

  revalidatePath("/");
  revalidatePath("admin:");
  revalidatePath("admin:/members");
  redirect("admin:/members?feedback=invitation_deleted");
}

// Both entry points retain the same canonical mutation context and production flow.
export async function executeBulkMemberInvite(formData: FormData) {
  return runAdminOnboarding("invite", formData, true);
}

export async function executeBulkInvitationRetry(formData: FormData) {
  const destination = await runInvitationResend(formData);
  return { ok: destination.endsWith("feedback=invitation_resent") };
}

export async function resendMemberInvitationAction(formData: FormData) {
  redirect(await runInvitationResend(formData));
}

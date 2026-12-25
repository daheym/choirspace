import "server-only";

import { createClient, type User } from "@supabase/supabase-js";
import { passwordRecoveryRedirectWithIntent } from "@/lib/auth-recovery-intent";
import { normalizeEmail } from "@/lib/member-onboarding";
import { toAuthEmailRateLimitError } from "@/lib/supabase/auth-email-errors";
import { getSupabaseConfig } from "@/lib/supabase/config";
import { getSupabaseServiceConfig } from "@/lib/supabase/service-config";
import type { Database } from "@/types/database";

// These clients run on the server with no browser and no persisted PKCE
// code-verifier storage: the request that sends an invite/recovery/magic-link
// email happens here, but the link is completed later by the recipient in
// their own browser, which never took part in this request. A PKCE `?code=`
// exchange can only succeed when the same client holds the matching
// code_verifier, so it cannot be produced by a stateless server call for a
// different device. `flowType: "implicit"` is set explicitly (rather than
// left as an implicit SDK default) so this is a deliberate, tested choice:
// GoTrue's Admin API (`auth.admin.inviteUserByEmail`) does not accept a PKCE
// code_challenge at all, and the public endpoints used below
// (`resetPasswordForEmail`, `signInWithOtp`) would otherwise silently send
// one that no one can ever redeem. Every redirect target these calls can send
// a user to (`/auth/invitation`, `/auth/setup`, `/auth/recovery-redirect`) has
// a client-side handler — InvitationSessionHandler / RecoverySessionHandler.
// Current email templates send TokenHash in the fragment and those handlers
// call verifyOtp only after an explicit button press. They also retain the
// implicit hash-session path for emails issued before the template rollout.
// Both paths are covered by scripts/auth-email-flow-check.mjs.
const serverAuthOptions = {
  autoRefreshToken: false,
  detectSessionInUrl: false,
  persistSession: false,
  flowType: "implicit",
} as const;

export type OnboardingAuthUser = Readonly<{
  id: string;
  email: string | null;
  emailConfirmedAt: string | null;
}>;

export class InvitationAuthIdentityError extends Error {
  constructor(code: string, cause?: unknown) {
    super(code, cause === undefined ? undefined : { cause });
    this.name = "InvitationAuthIdentityError";
  }
}

// Exported so that lib/privileged/global-identity-deletion.ts can reach the
// same, already-approved Auth Admin client rather than building a second one
// with its own options. It is the only consumer outside this file, and
// scripts/global-auth-deletion-gate-check.mjs asserts that the deletion
// operation itself lives there and nowhere else.
export function createAuthAdminClient() {
  const { key, url } = getSupabaseServiceConfig();
  return createClient<Database>(url, key, { auth: serverAuthOptions });
}

function createPublicAuthDeliveryClient() {
  const { key, url } = getSupabaseConfig();
  return createClient<Database>(url, key, { auth: serverAuthOptions });
}

function normalizeAuthEmail(email: string | null | undefined) {
  const normalized = email ? normalizeEmail(email) : null;
  return normalized || null;
}

function isValidAuthUserId(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(
    value,
  );
}

function isValidNormalizedAuthEmail(value: string) {
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(value);
}

function toOnboardingAuthUser(user: User): OnboardingAuthUser {
  return Object.freeze({
    id: user.id,
    email: user.email ?? null,
    emailConfirmedAt: user.email_confirmed_at ?? null,
  });
}

export function validateOnboardingAuthUser(
  user: OnboardingAuthUser | null | undefined,
  invitationEmail: string,
) {
  const expectedEmail = normalizeAuthEmail(invitationEmail);
  const actualEmail = normalizeAuthEmail(user?.email);

  if (
    !user ||
    !isValidAuthUserId(user.id) ||
    !expectedEmail ||
    !isValidNormalizedAuthEmail(expectedEmail) ||
    !actualEmail ||
    !isValidNormalizedAuthEmail(actualEmail) ||
    actualEmail !== expectedEmail
  ) {
    throw new InvitationAuthIdentityError(
      "invitation_auth_identity_mismatch",
    );
  }

  return user;
}

export async function findOnboardingAuthUserById(
  userId: string,
  invitationEmail: string,
) {
  if (!isValidAuthUserId(userId)) {
    throw new InvitationAuthIdentityError(
      "invitation_auth_identity_mismatch",
    );
  }

  try {
    const { data, error } = await createAuthAdminClient().auth.admin.getUserById(
      userId,
    );
    if (error) throw error;
    const user = data?.user ? toOnboardingAuthUser(data.user) : null;
    const validated = validateOnboardingAuthUser(user, invitationEmail);
    if (validated.id !== userId) {
      throw new InvitationAuthIdentityError(
        "invitation_auth_identity_mismatch",
      );
    }
    return validated;
  } catch (error) {
    if (error instanceof InvitationAuthIdentityError) throw error;
    throw new InvitationAuthIdentityError(
      "invitation_auth_identity_lookup_failed",
      error,
    );
  }
}

// Bounded scan of the Auth directory for exactly one normalized address.
//
// A failed admin onboarding attempt can leave a real Auth identity behind with
// nothing in the application database pointing at it: the membership write
// never happened, so the invitation's auth_user_id was never filled in. Those
// orphans cannot be recovered through `getUserById`, and GoTrue's admin API
// exposes no server-side email filter, so the retry path reads the directory
// once and matches on the exact normalized address. The caller must first
// verify permission to manage this invitation. This lookup identifies only
// the account associated with that address.
const AUTH_DIRECTORY_PAGE_SIZE = 200;
const AUTH_DIRECTORY_PAGE_LIMIT = 50;

export async function findOnboardingAuthUserByEmail(invitationEmail: string) {
  const normalizedEmail = normalizeAuthEmail(invitationEmail);
  if (!normalizedEmail || !isValidNormalizedAuthEmail(normalizedEmail)) {
    throw new InvitationAuthIdentityError(
      "invitation_auth_identity_mismatch",
    );
  }

  try {
    const admin = createAuthAdminClient();
    for (let page = 1; page <= AUTH_DIRECTORY_PAGE_LIMIT; page += 1) {
      const { data, error } = await admin.auth.admin.listUsers({
        page,
        perPage: AUTH_DIRECTORY_PAGE_SIZE,
      });
      if (error) throw error;

      const users = data?.users ?? [];
      const matches = users.filter(
        (user) => normalizeAuthEmail(user.email) === normalizedEmail,
      );
      if (matches.length > 1) {
        throw new InvitationAuthIdentityError(
          "invitation_auth_identity_ambiguous",
        );
      }
      if (matches[0]) {
        return validateOnboardingAuthUser(
          toOnboardingAuthUser(matches[0]),
          normalizedEmail,
        );
      }
      if (users.length < AUTH_DIRECTORY_PAGE_SIZE) return null;
    }

    return null;
  } catch (error) {
    if (error instanceof InvitationAuthIdentityError) throw error;
    throw new InvitationAuthIdentityError(
      "invitation_auth_identity_lookup_failed",
      error,
    );
  }
}

// GoTrue refuses to create or invite an address that already owns an identity.
//
// That refusal is not an error condition for onboarding: it means the identity
// this flow wants already exists globally and must be reused. It becomes
// reachable as soon as a membership no longer keeps the email -> identity
// mapping in the choir database -- which is exactly what privacy-safe removal
// does -- so it has to be recognised rather than surfaced as "delivery failed".
//
// Matched on GoTrue's stable error code first, with the documented message as a
// fallback for older responses that carry no code. Never matched on incidental
// text, and the raw provider error is never surfaced to a caller.
const AUTH_EMAIL_EXISTS_CODES = new Set(["email_exists", "user_already_exists"]);

export function isAuthEmailExistsError(error: unknown): boolean {
  for (let current: unknown = error, depth = 0; current && depth < 5; depth += 1) {
    if (typeof current !== "object") break;

    const candidate = current as {
      cause?: unknown;
      code?: unknown;
      message?: unknown;
      status?: unknown;
    };
    if (typeof candidate.code === "string" && AUTH_EMAIL_EXISTS_CODES.has(candidate.code)) {
      return true;
    }
    if (
      candidate.status === 422 &&
      typeof candidate.message === "string" &&
      /already been registered|already exists/iu.test(candidate.message)
    ) {
      return true;
    }

    current = candidate.cause;
  }

  return false;
}

export async function inviteOnboardingAuthUser({
  displayName,
  email,
  redirectTo,
}: {
  displayName: string | null;
  email: string;
  redirectTo: string;
}) {
  try {
    const { data, error } = await createAuthAdminClient().auth.admin.inviteUserByEmail(
      email,
      {
        redirectTo,
        data: {
          onboarding_source: "admin",
          ...(displayName ? { display_name: displayName } : {}),
        },
      },
    );
    if (error) throw error;
    return validateOnboardingAuthUser(
      data?.user ? toOnboardingAuthUser(data.user) : null,
      email,
    );
  } catch (error) {
    if (error instanceof InvitationAuthIdentityError) throw error;
    const rateLimitError = toAuthEmailRateLimitError(error);
    if (rateLimitError) throw rateLimitError;
    throw new InvitationAuthIdentityError(
      "invitation_auth_identity_operation_failed",
      error,
    );
  }
}

export async function createOnboardingAuthUser({
  displayName,
  email,
}: {
  displayName: string | null;
  email: string;
}) {
  try {
    const { data, error } = await createAuthAdminClient().auth.admin.createUser({
      email,
      email_confirm: true,
      // Auth generates an unknown random password when password is omitted.
      // This server-owned marker distinguishes it from a member's choice.
      app_metadata: { password_setup_completed: false },
      user_metadata: {
        onboarding_source: "admin",
        ...(displayName ? { display_name: displayName } : {}),
      },
    });
    if (error) throw error;
    return validateOnboardingAuthUser(
      data?.user ? toOnboardingAuthUser(data.user) : null,
      email,
    );
  } catch (error) {
    if (error instanceof InvitationAuthIdentityError) throw error;
    throw new InvitationAuthIdentityError(
      "invitation_auth_identity_operation_failed",
      error,
    );
  }
}

export async function sendOnboardingMagicLink({
  email,
  redirectTo,
}: {
  email: string;
  redirectTo: string;
}) {
  const { error } = await createPublicAuthDeliveryClient().auth.signInWithOtp({
    email,
    options: {
      emailRedirectTo: redirectTo,
      shouldCreateUser: false,
    },
  });
  if (error) throw toAuthEmailRateLimitError(error) ?? error;
}

export async function sendOnboardingRecoveryLink({
  email,
  redirectTo,
}: {
  email: string;
  redirectTo: string;
}) {
  const authorizedRedirect = passwordRecoveryRedirectWithIntent({
    email,
    redirectTo,
  });
  const { error } = await createPublicAuthDeliveryClient().auth.resetPasswordForEmail(
    email,
    { redirectTo: authorizedRedirect },
  );
  if (error) throw toAuthEmailRateLimitError(error) ?? error;
}

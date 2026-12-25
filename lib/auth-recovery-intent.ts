import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";
import {
  PASSWORD_RECOVERY_COOKIE_MAX_AGE,
  PASSWORD_RECOVERY_INTENT_PARAMETER,
  hasRecentRecoveryRequest,
} from "@/lib/auth-recovery";
import { normalizeEmail } from "@/lib/member-onboarding";
import { getSupabaseServiceConfig } from "@/lib/supabase/service-config";

const RECOVERY_INTENT_VERSION = "v1";
const RECOVERY_INTENT_MAX_AGE_SECONDS = 24 * 60 * 60;
const TOKEN_FUTURE_SKEW_SECONDS = 60;
const RECOVERY_REQUEST_BINDING_SKEW_MS = 60 * 1000;
const TOKEN_PATTERN = /^v1\.([0-9]{1,12})\.([A-Za-z0-9_-]{43})$/u;

const RECOVERY_INTENT_DOMAIN = "choirspace:password-recovery-intent:v1";
const RECOVERY_SESSION_DOMAIN = "choirspace:password-recovery-session:v1";

type RecoveryUser = Readonly<{
  email?: string | null;
  id: string;
  recovery_sent_at?: string | null;
}>;

type RecoveryClaims = Readonly<{
  amr?: unknown;
  session_id?: unknown;
  sub?: unknown;
}>;

export type PasswordRecoverySessionIdentity = Readonly<{
  sessionId: string;
  userId: string;
}>;

function signingKey() {
  return getSupabaseServiceConfig().key;
}

function signature(domain: string, subject: string, issuedAt: number) {
  return createHmac("sha256", signingKey())
    .update(`${domain}\n${subject}\n${issuedAt}`, "utf8")
    .digest();
}

function createSignedToken(
  domain: string,
  subject: string,
  now: number,
) {
  const issuedAt = Math.floor(now / 1000);
  const encodedSignature = signature(domain, subject, issuedAt).toString(
    "base64url",
  );
  return `${RECOVERY_INTENT_VERSION}.${issuedAt}.${encodedSignature}`;
}

function verifiedSignedTokenIssuedAt({
  domain,
  maxAgeSeconds,
  now,
  subject,
  token,
}: {
  domain: string;
  maxAgeSeconds: number;
  now: number;
  subject: string;
  token: string | null | undefined;
}) {
  const match = token?.match(TOKEN_PATTERN);
  if (!match) return null;

  const issuedAt = Number(match[1]);
  const nowSeconds = Math.floor(now / 1000);
  if (
    !Number.isSafeInteger(issuedAt) ||
    issuedAt > nowSeconds + TOKEN_FUTURE_SKEW_SECONDS ||
    nowSeconds - issuedAt > maxAgeSeconds
  ) {
    return null;
  }

  let suppliedSignature: Buffer;
  try {
    suppliedSignature = Buffer.from(match[2], "base64url");
  } catch {
    return null;
  }

  const expectedSignature = signature(domain, subject, issuedAt);
  return (
    suppliedSignature.length === expectedSignature.length &&
    timingSafeEqual(suppliedSignature, expectedSignature)
  )
    ? issuedAt
    : null;
}

function verifySignedToken(
  options: Parameters<typeof verifiedSignedTokenIssuedAt>[0],
) {
  return verifiedSignedTokenIssuedAt(options) !== null;
}

function recoverySessionSubject(userId: string, sessionId: string) {
  return `${userId.toLowerCase()}\n${sessionId}`;
}

function authenticationMethods(claims: RecoveryClaims) {
  if (!Array.isArray(claims.amr)) return [];

  return claims.amr.flatMap((entry) => {
    if (typeof entry === "string") return [entry];
    if (
      entry &&
      typeof entry === "object" &&
      "method" in entry &&
      typeof entry.method === "string"
    ) {
      return [entry.method];
    }
    return [];
  });
}

function recoverySessionIdentity(
  user: RecoveryUser | null | undefined,
  claims: RecoveryClaims | null | undefined,
) {
  if (
    !user ||
    !claims ||
    typeof claims.sub !== "string" ||
    claims.sub !== user.id ||
    typeof claims.session_id !== "string" ||
    !claims.session_id
  ) {
    return null;
  }

  return Object.freeze({
    sessionId: claims.session_id,
    userId: user.id,
  });
}

export function createPasswordRecoveryIntent(email: string, now = Date.now()) {
  const normalizedEmail = normalizeEmail(email);
  if (!normalizedEmail) throw new Error("password_recovery_email_missing");

  return createSignedToken(RECOVERY_INTENT_DOMAIN, normalizedEmail, now);
}

export function verifyPasswordRecoveryIntent(
  token: string | null | undefined,
  email: string | null | undefined,
  now = Date.now(),
) {
  const normalizedEmail = email ? normalizeEmail(email) : "";
  if (!normalizedEmail) return false;

  try {
    return verifySignedToken({
      domain: RECOVERY_INTENT_DOMAIN,
      maxAgeSeconds: RECOVERY_INTENT_MAX_AGE_SECONDS,
      now,
      subject: normalizedEmail,
      token,
    });
  } catch {
    return false;
  }
}

function verifyPasswordRecoveryRequestIntent(
  token: string | null | undefined,
  user: RecoveryUser,
  now: number,
) {
  const normalizedEmail = user.email ? normalizeEmail(user.email) : "";
  const recoverySentAt = user.recovery_sent_at
    ? Date.parse(user.recovery_sent_at)
    : Number.NaN;
  if (!normalizedEmail || !Number.isFinite(recoverySentAt)) return false;

  try {
    const issuedAt = verifiedSignedTokenIssuedAt({
      domain: RECOVERY_INTENT_DOMAIN,
      maxAgeSeconds: RECOVERY_INTENT_MAX_AGE_SECONDS,
      now,
      subject: normalizedEmail,
      token,
    });
    return issuedAt !== null &&
      Math.abs(recoverySentAt - issuedAt * 1000) <=
        RECOVERY_REQUEST_BINDING_SKEW_MS;
  } catch {
    return false;
  }
}

export function passwordRecoveryRedirectWithIntent({
  email,
  now = Date.now(),
  redirectTo,
}: {
  email: string;
  now?: number;
  redirectTo: string;
}) {
  const redirect = new URL(redirectTo);
  if (redirect.protocol !== "http:" && redirect.protocol !== "https:") {
    throw new Error("password_recovery_redirect_invalid");
  }
  redirect.searchParams.set(
    PASSWORD_RECOVERY_INTENT_PARAMETER,
    createPasswordRecoveryIntent(email, now),
  );
  return redirect.toString();
}

/**
 * Establishes the one narrow recovery capability that may mint the HTTP-only
 * continuation cookie. `claims` must come from Supabase Auth `getClaims()`;
 * the caller must also obtain `user` from `getUser()` for a fresh email value.
 *
 * PKCE recovery tokens identify themselves as `recovery`. Current GoTrue
 * implicit recovery tokens use the generic `otp` AMR, just like magic links.
 * Both paths require the HMAC intent delivered only in the recovery email
 * redirect, and its issue time must match the account's current recovery
 * request. AMR values persist when a session is refreshed, so `recovery` alone
 * cannot prove that the current recovery link was consumed. A password,
 * magic-link, invitation, or older recovery session cannot mint a recovery
 * continuation merely because the account has a fresh `recovery_sent_at`
 * value.
 */
export function authorizePasswordRecoveryEntry({
  claims,
  intent,
  now = Date.now(),
  user,
}: {
  claims: RecoveryClaims | null | undefined;
  intent: string | null | undefined;
  now?: number;
  user: RecoveryUser | null | undefined;
}): PasswordRecoverySessionIdentity | null {
  const identity = recoverySessionIdentity(user, claims);
  if (
    !identity ||
    !user ||
    !claims ||
    !hasRecentRecoveryRequest(user.recovery_sent_at, now)
  ) {
    return null;
  }

  const methods = authenticationMethods(claims);
  return (methods.includes("recovery") || methods.includes("otp")) &&
    verifyPasswordRecoveryRequestIntent(intent, user, now)
    ? identity
    : null;
}

export function createPasswordRecoverySessionProof(
  identity: PasswordRecoverySessionIdentity,
  now = Date.now(),
) {
  return createSignedToken(
    RECOVERY_SESSION_DOMAIN,
    recoverySessionSubject(identity.userId, identity.sessionId),
    now,
  );
}

export function authorizePasswordRecoveryContinuation({
  claims,
  now = Date.now(),
  proof,
  recoveryUserId,
  user,
}: {
  claims: RecoveryClaims | null | undefined;
  now?: number;
  proof: string | null | undefined;
  recoveryUserId: string | null | undefined;
  user: RecoveryUser | null | undefined;
}): PasswordRecoverySessionIdentity | null {
  const identity = recoverySessionIdentity(user, claims);
  if (
    !identity ||
    !user ||
    recoveryUserId !== user.id ||
    !hasRecentRecoveryRequest(user.recovery_sent_at, now)
  ) {
    return null;
  }

  try {
    return verifySignedToken({
      domain: RECOVERY_SESSION_DOMAIN,
      maxAgeSeconds: PASSWORD_RECOVERY_COOKIE_MAX_AGE,
      now,
      subject: recoverySessionSubject(identity.userId, identity.sessionId),
      token: proof,
    })
      ? identity
      : null;
  } catch {
    return null;
  }
}

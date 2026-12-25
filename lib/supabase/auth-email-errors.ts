import "server-only";

// Supabase Auth (GoTrue) enforces a short per-recipient cooldown between two
// emails sent to the same address, independent of SMTP/mail-provider health.
// The Supabase dashboard's own "send recovery email" action is typically the
// first send in the window and therefore succeeds, while an app-driven
// invite/create/resend attempt can be rejected shortly after a prior attempt
// to the same address. This module gives that specific condition a typed
// shape so callers can distinguish "please wait a moment" from a real
// delivery failure, instead of collapsing both into the same generic error.
const RATE_LIMIT_STATUS = 429;
const RATE_LIMIT_CODE = "over_email_send_rate_limit";
const RATE_LIMIT_MESSAGE_PATTERN =
  /you can only request this after (\d+) seconds/iu;

export class AuthEmailRateLimitError extends Error {
  readonly retryAfterSeconds: number | null;

  constructor(cause: unknown) {
    super("auth_email_rate_limited", { cause });
    this.name = "AuthEmailRateLimitError";
    this.retryAfterSeconds = parseRetryAfterSeconds(cause);
  }
}

export function isAuthEmailRateLimitError(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }

  const status = (error as { status?: unknown }).status;
  if (status !== RATE_LIMIT_STATUS) {
    return false;
  }

  const code = (error as { code?: unknown }).code;
  if (code === RATE_LIMIT_CODE) {
    return true;
  }

  const message = error instanceof Error ? error.message : "";
  return RATE_LIMIT_MESSAGE_PATTERN.test(message);
}

/**
 * Converts a raw Supabase Auth error into an {@link AuthEmailRateLimitError}
 * when it matches the per-recipient send cooldown, otherwise returns null so
 * the caller can keep its existing handling for every other error.
 */
export function toAuthEmailRateLimitError(
  error: unknown,
): AuthEmailRateLimitError | null {
  return isAuthEmailRateLimitError(error)
    ? new AuthEmailRateLimitError(error)
    : null;
}

function parseRetryAfterSeconds(error: unknown): number | null {
  const message = error instanceof Error ? error.message : "";
  const match = RATE_LIMIT_MESSAGE_PATTERN.exec(message);
  return match ? Number(match[1]) : null;
}

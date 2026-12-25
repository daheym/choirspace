"use client";

import {
  isAuthRetryableFetchError,
  type AuthError,
  type Session,
} from "@supabase/supabase-js";

export type SupabaseSessionResult =
  | Readonly<{ kind: "authenticated"; session: Session }>
  | Readonly<{ kind: "network_unavailable" }>
  | Readonly<{ kind: "stale_refresh_token" }>
  | Readonly<{ kind: "explicit_rejection" }>
  | Readonly<{ kind: "no_session" }>;

const staleRefreshTokenCodes = new Set([
  "refresh_token_already_used",
  "refresh_token_not_found",
]);

function isStaleRefreshTokenError(error: AuthError) {
  if (error.code && staleRefreshTokenCodes.has(error.code)) {
    return true;
  }

  // Older GoTrue/auth-js combinations did not always expose `code`. Keep the
  // fallback tied to the refresh credential and the two known terminal cases;
  // a generic 400 or non-retryable AuthError is not enough.
  const normalizedMessage = error.message.toLowerCase().replaceAll("_", " ");
  return normalizedMessage.includes("refresh token") && (
    normalizedMessage.includes("not found") ||
    normalizedMessage.includes("already used")
  );
}

export function classifySupabaseSessionResult(
  session: Session | null,
  error: AuthError | null,
): SupabaseSessionResult {
  if (session && !error) {
    return { kind: "authenticated", session };
  }
  if (error && isAuthRetryableFetchError(error)) {
    return { kind: "network_unavailable" };
  }
  if (error && isStaleRefreshTokenError(error)) {
    return { kind: "stale_refresh_token" };
  }
  if (error) {
    return { kind: "explicit_rejection" };
  }
  return { kind: "no_session" };
}

"use server";

import { normalizeEmail } from "@/lib/member-onboarding";
import { AuthEmailRateLimitError } from "@/lib/supabase/auth-email-errors";
import { getSiteUrl } from "@/lib/supabase/config";
import { sendOnboardingRecoveryLink } from "@/lib/supabase/privileged-client";
import { assertWritesEnabled } from "@/lib/write-freeze";

export async function requestPasswordRecoveryLinkAction(email: string) {
  assertWritesEnabled();
  if (typeof email !== "string") return { error: true };

  const normalizedEmail = normalizeEmail(email);
  if (
    normalizedEmail.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(normalizedEmail)
  ) {
    return { error: true };
  }

  const siteUrl = getSiteUrl();
  if (!siteUrl) return { error: true };

  try {
    // The server signs the recovery intent into the emailed redirect. Returning
    // that intent to the browser that requested an arbitrary address would let
    // the requester combine it with a non-recovery email session.
    await sendOnboardingRecoveryLink({
      email: normalizedEmail,
      redirectTo: new URL("/auth/recovery-redirect", siteUrl).toString(),
    });
  } catch (error) {
    if (error instanceof AuthEmailRateLimitError) {
      return { error: true, rateLimited: true };
    }
    return { error: true };
  }

  return { error: false };
}

"use server";

import { cookies } from "next/headers";
import { isAppLocale, localeCookieName } from "@/i18n/config";
import { createClient } from "@/lib/supabase/server";
import { updateScopedProfilePresentationAction } from "@/lib/actions/scoped-profile";
import { CURRENT_ACCOUNT_ONBOARDING_VERSION } from "@/lib/onboarding/first-use";
import { assertWritesEnabled } from "@/lib/write-freeze";

export async function saveAccountLocale(locale: unknown) {
  assertWritesEnabled();
  if (typeof locale !== "string" || !isAppLocale(locale)) return { ok: false };
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return { ok: false };
  const result = await supabase.auth.updateUser({ data: { locale } });
  if (result.error || result.data.user?.user_metadata.locale !== locale) return { ok: false };
  (await cookies()).set(localeCookieName, locale, {
    path: "/", maxAge: 31536000, sameSite: "lax",
  });
  return { ok: true };
}

export async function completeAccountSetup(organizationId: string, input: unknown) {
  assertWritesEnabled();
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user || !isAppLocale(data.user.user_metadata.locale)) {
    return { ok: false, error: "profile_mutation_failed" } as const;
  }
  // Keep the exact existing allowlist, validation and membership authorization.
  const result = await updateScopedProfilePresentationAction(organizationId, input);
  if (!result.ok) return result;
  const version = Math.max(
    CURRENT_ACCOUNT_ONBOARDING_VERSION,
    Number.isInteger(data.user.user_metadata.account_onboarding_version)
      ? data.user.user_metadata.account_onboarding_version : 0,
  );
  const saved = await supabase.auth.updateUser({ data: { account_onboarding_version: version } });
  if (saved.error || saved.data.user?.user_metadata.account_onboarding_version !== version) {
    return { ok: false, error: "profile_mutation_failed" } as const;
  }
  return { ok: true } as const;
}

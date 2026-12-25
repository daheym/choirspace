"use server";

import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { MINIMUM_PASSWORD_LENGTH } from "@/lib/password-policy";
import { requestPrivatePwaCleanup } from "@/lib/pwa-cleanup-request";
import { createClient } from "@/lib/supabase/server";
import { ORGANIZATION_SETTINGS_ID } from "@/lib/organization/constants";
import { resolveOrganizationAccess } from "@/lib/access/organization-access";
import { assertWritesEnabled } from "@/lib/write-freeze";
import { sendOnboardingMagicLink } from "@/lib/supabase/privileged-client";
import { getSiteUrl } from "@/lib/supabase/config";

export type AccountSetupState = {
  message?: string;
};

export async function requestAccountSetupLinkAction(email: string) {
  assertWritesEnabled();
  if (typeof email !== "string") return { error: true };
  const normalizedEmail = email.trim().toLowerCase();
  if (normalizedEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    return { error: true };
  }
  const siteUrl = getSiteUrl();
  if (!siteUrl) return { error: true };
  try {
    // Stateless implicit delivery also works when email opens in another
    // browser or outside the installed PWA. This never creates an identity.
    await sendOnboardingMagicLink({ email: normalizedEmail,
      redirectTo: new URL("/auth/setup", siteUrl).toString() });
  } catch (error) {
    const status = (error as { status?: number }).status ?? 0;
    // Match password recovery's non-enumerating response for unknown accounts.
    if (!status || status === 429 || status >= 500) return { error: true };
  }
  return { error: false };
}

export async function completeAccountSetupAction(
  _state: AccountSetupState,
  formData: FormData,
) {
  assertWritesEnabled();
  const t = await getTranslations("auth.errors");
  const password = String(formData.get("password") ?? "");
  const passwordConfirmation = String(
    formData.get("password_confirmation") ?? "",
  );
  const displayName = String(formData.get("display_name") ?? "").trim();

  if (displayName.length > 120) {
    return { message: t("displayNameTooLong") };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { message: t("accountSetupSessionInvalid") };
  }

  let choirContext;
  try {
    choirContext = await resolveOrganizationAccess(ORGANIZATION_SETTINGS_ID, undefined, {
      allowIncompleteAdminCreatedSetup: true,
    });
  } catch {
    return { message: t("accountSetupSessionInvalid") };
  }

  const { data: membership } = await supabase
    .from("organization_memberships")
    .select("id, user_id, account_setup_status, display_name")
    .eq("id", choirContext.membershipId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!membership || !["setup_required", "delivery_failed", "ready"].includes(membership.account_setup_status)) {
    return { message: t("accountSetupSessionInvalid") };
  }

  if (!membership.display_name?.trim() && !displayName) {
    return { message: t("displayNameRequired") };
  }

  const { data: hasPassword, error: passwordStateError } = await supabase.rpc(
    "current_user_has_password",
  );
  if (passwordStateError) {
    return { message: t("accountSetupStateFailed") };
  }

  // A prior attempt may have saved the password but lost its response. Finish
  // that setup without forcing another password or getting stuck on same_password.
  if (!hasPassword) {
    if (password.length < MINIMUM_PASSWORD_LENGTH) {
      return { message: t("passwordTooShort") };
    }
    if (password !== passwordConfirmation) {
      return { message: t("passwordsDoNotMatch") };
    }
    const { error } = await supabase.auth.updateUser({ password });
    if (error) {
      return { message: t("passwordUpdateFailed") };
    }
  }

  try {
    const { error: profileError } = await supabase.rpc(
      "complete_account_setup_state",
      {
        target_membership_id: choirContext.membershipId,
        target_display_name: displayName,
      },
    );

    if (profileError) {
      console.error("[account-setup] state completion failed", { code: profileError.code });
      return { message: t("accountSetupStateFailed") };
    }
  } catch {
    return { message: t("accountSetupStateFailed") };
  }

  await supabase.auth.signOut({ scope: "local" });
  await requestPrivatePwaCleanup();
  redirect("/login?setupComplete=true");
}

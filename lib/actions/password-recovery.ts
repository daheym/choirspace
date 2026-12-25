"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import {
  PASSWORD_RECOVERY_COOKIE,
  PASSWORD_RECOVERY_DESTINATION_COOKIE,
  PASSWORD_RECOVERY_PROOF_COOKIE,
} from "@/lib/auth-recovery";
import { authorizePasswordRecoveryContinuation } from "@/lib/auth-recovery-intent";
import { getSafeAuthenticationDestination } from "@/lib/internal-destination";
import { MINIMUM_PASSWORD_LENGTH } from "@/lib/password-policy";
import { requestPrivatePwaCleanup } from "@/lib/pwa-cleanup-request";
import { createClient } from "@/lib/supabase/server";
import { assertWritesEnabled } from "@/lib/write-freeze";

export type ResetPasswordState = {
  message?: string;
};

export async function resetPasswordAction(
  _state: ResetPasswordState,
  formData: FormData,
) {
  assertWritesEnabled();
  const t = await getTranslations("auth.errors");
  const password = String(formData.get("password") ?? "");
  const passwordConfirmation = String(
    formData.get("password_confirmation") ?? "",
  );

  if (password.length < MINIMUM_PASSWORD_LENGTH) {
    return { message: t("passwordTooShort") };
  }

  if (password !== passwordConfirmation) {
    return { message: t("passwordsDoNotMatch") };
  }

  const cookieStore = await cookies();
  const recoveryUserId = cookieStore.get(PASSWORD_RECOVERY_COOKIE)?.value;
  const recoveryProof = cookieStore.get(
    PASSWORD_RECOVERY_PROOF_COOKIE,
  )?.value;
  const recoveryDestination = getSafeAuthenticationDestination(
    cookieStore.get(PASSWORD_RECOVERY_DESTINATION_COOKIE)?.value,
    "",
  );
  const supabase = await createClient();
  const { data: claimsData, error: claimsError } =
    await supabase.auth.getClaims();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();
  const recoveryIdentity = claimsError || userError
    ? null
    : authorizePasswordRecoveryContinuation({
      claims: claimsData?.claims,
      proof: recoveryProof,
      recoveryUserId,
      user,
    });

  if (!user || !recoveryIdentity) {
    cookieStore.delete(PASSWORD_RECOVERY_COOKIE);
    cookieStore.delete(PASSWORD_RECOVERY_PROOF_COOKIE);
    cookieStore.delete(PASSWORD_RECOVERY_DESTINATION_COOKIE);
    return { message: t("recoverySessionInvalid") };
  }

  const { error } = await supabase.auth.updateUser({ password });

  if (error) {
    return { message: t("passwordUpdateFailed") };
  }

  try {
    const { error: stateError } = await supabase.rpc(
      "complete_recovered_account_setup_state",
    );
    if (stateError) {
      return { message: t("recoveryStateFailed") };
    }
  } catch {
    return { message: t("recoveryStateFailed") };
  }

  await supabase.auth.signOut({ scope: "local" });
  await requestPrivatePwaCleanup();
  cookieStore.delete(PASSWORD_RECOVERY_COOKIE);
  cookieStore.delete(PASSWORD_RECOVERY_PROOF_COOKIE);
  cookieStore.delete(PASSWORD_RECOVERY_DESTINATION_COOKIE);
  const loginQuery = new URLSearchParams({ passwordUpdated: "true" });
  if (recoveryDestination.accepted) {
    loginQuery.set("next", recoveryDestination.path);
  }
  redirect(`/login?${loginQuery}`);
}

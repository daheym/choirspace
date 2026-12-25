"use server";

import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import {
  ACCOUNT_DELETION_PENDING_PATH,
  isAccountDeletionPending,
} from "@/lib/account-deletion/pending-lock";
import { createClient } from "@/lib/supabase/server";
import { resolveAuthenticatedDestination } from "@/lib/access/authentication-destination";
import { assertWritesEnabled } from "@/lib/write-freeze";

export type LoginState = {
  message?: string;
};

export async function loginAction(_state: LoginState, formData: FormData) {
  assertWritesEnabled();
  const t = await getTranslations("auth.errors");
  const email = String(formData.get("email") ?? "");
  const password = String(formData.get("password") ?? "");
  const next = formData.get("next");
  const supabase = await createClient();

  const { error } = await supabase.auth.signInWithPassword({
    email,
    password,
  });

  if (error) {
    return { message: t("invalidCredentials") };
  }

  // Correct credentials are not enough while a global account deletion is
  // pending. The session that was just created is revoked again immediately, so
  // signing in cannot be used to keep a closed account alive or to accumulate
  // new state the deletion pipeline has already decided about.
  if (await isAccountDeletionPending()) {
    await supabase.auth.signOut({ scope: "global" });
    redirect(ACCOUNT_DELETION_PENDING_PATH);
  }

  const destination = await resolveAuthenticatedDestination(
    typeof next === "string" ? next : null,
  );
  redirect(destination);
}

export async function logoutAction() {
  assertWritesEnabled();
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}

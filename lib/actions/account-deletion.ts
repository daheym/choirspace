"use server";

import { revalidatePath } from "next/cache";
import { verifyPasswordReauthentication } from "@/lib/account-deletion/reauthentication";
import { createClient } from "@/lib/supabase/server";
import { assertWritesEnabled } from "@/lib/write-freeze";

// The database resolves the caller from Auth, refuses sole-owner deletion,
// and commits cleanup, the access lock and the identity worker request together.
export type AccountDeletionResult = Readonly<
  | { status: "requested" }
  | { status: "blocked_sole_owner" }
  | {
      status: "error";
      error:
        | "not_authenticated"
        | "password_required"
        | "invalid_credentials"
        | "provider_reauthentication_unsupported"
        | "reauthentication_unavailable"
        | "confirmation_required"
        | "deletion_failed";
    }
>;

const CONFIRMATION_FIELD = "confirm_account_deletion";
const CONFIRMATION_VALUE = "delete";

export async function requestAccountDeletionAction(
  _previous: AccountDeletionResult | null,
  formData: FormData,
): Promise<AccountDeletionResult> {
  assertWritesEnabled();

  // An explicit, typed destructive confirmation. Not a substitute for
  // re-authentication -- it sits on top of it -- but it is what keeps a stray
  // click from being enough.
  if (String(formData.get(CONFIRMATION_FIELD) ?? "") !== CONFIRMATION_VALUE) {
    return { status: "error", error: "confirmation_required" };
  }

  const reauthenticated = await verifyPasswordReauthentication(
    formData.get("password"),
  );
  if (!reauthenticated.ok) {
    return { status: "error", error: reauthenticated.error };
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .rpc("request_account_deletion")
    .maybeSingle();

  if (error || !data) {
    if (error) {
      console.error("The self-service account deletion request failed.", {
        code: error.code,
      });
    }
    return { status: "error", error: "deletion_failed" };
  }

  if (data.outcome !== "account_deletion_requested") {
    if (data.blocking_reason === "sole_owner") {
      return { status: "blocked_sole_owner" };
    }

    return { status: "error", error: "deletion_failed" };
  }

  // Revoke refresh tokens across devices. The deletion lock blocks access
  // with an unexpired access token on every membership check.
  const { error: signOutError } = await supabase.auth.signOut({
    scope: "global",
  });
  if (signOutError) {
    console.error("Global sign-out after account deletion failed.", {
      name: signOutError.name,
    });
    // Not reported as a failure: the deletion request is committed and the lock
    // is what actually denies access. Reporting an error here would tell the
    // person their deletion did not happen, which would be untrue.
  }

  revalidatePath("/");

  return { status: "requested" };
}

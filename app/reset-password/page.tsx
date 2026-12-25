import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ResetPasswordForm } from "@/components/ResetPasswordForm";
import { WorkspaceAuthShell } from "@/components/workspace/WorkspaceAuthShell";
import {
  PASSWORD_RECOVERY_COOKIE,
  PASSWORD_RECOVERY_PROOF_COOKIE,
  hasRecentRecoveryRequest,
} from "@/lib/auth-recovery";
import { authorizePasswordRecoveryContinuation } from "@/lib/auth-recovery-intent";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("auth");

  return { title: t("resetPassword") };
}

export default async function ResetPasswordPage() {
  const [t, cookieStore, supabase] = await Promise.all([
    getTranslations("auth"),
    cookies(),
    createClient(),
  ]);
  const { data: claimsData, error: claimsError } =
    await supabase.auth.getClaims();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();
  const recoveryUserId = cookieStore.get(PASSWORD_RECOVERY_COOKIE)?.value;
  const recoveryProof = cookieStore.get(
    PASSWORD_RECOVERY_PROOF_COOKIE,
  )?.value;
  const recoveryIdentity = claimsError || userError
    ? null
    : authorizePasswordRecoveryContinuation({
      claims: claimsData?.claims,
      proof: recoveryProof,
      recoveryUserId,
      user,
    });

  if (!user || !recoveryIdentity) {
    if (user && hasRecentRecoveryRequest(user.recovery_sent_at)) {
      // Cookie mutation is not supported while rendering a Server Component.
      // Let the response-aware logout Route Handler clear the Auth/recovery
      // cookies and request private PWA cleanup before reaching login.
      redirect("/logout?recoveryInvalid=true");
    }

    redirect(user ? "/" : "/login?authError=recoverySessionInvalid");
  }

  return (
    <WorkspaceAuthShell
      description={t("resetPasswordDescription")}
      title={t("resetPassword")}
    >
      <ResetPasswordForm />
    </WorkspaceAuthShell>
  );
}

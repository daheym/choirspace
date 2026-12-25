import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { AccountSetupForm } from "@/components/AccountSetupForm";
import { ForgotPasswordForm } from "@/components/ForgotPasswordForm";
import { WorkspaceAuthShell } from "@/components/workspace/WorkspaceAuthShell";
import { getCurrentUserAndProfile } from "@/lib/auth";
import { isExpiredGuest } from "@/lib/access/organization-access";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("auth");
  return { title: t("completeAccountSetup") };
}

export default async function AccountSetupPage() {
  const [t, context] = await Promise.all([
    getTranslations("auth"),
    getCurrentUserAndProfile(),
  ]);
  const { user, supabase } = context;
  if (!user) {
    return (
      <WorkspaceAuthShell
        description={t("requestSetupLinkDescription")}
        title={t("finishAccountSetup")}
      >
        <ForgotPasswordForm setup />
        <Link
          className="mt-5 block text-center text-sm font-semibold text-[var(--workspace-accent-text)]"
          href="/login"
        >
          {t("backToSignIn")}
        </Link>
      </WorkspaceAuthShell>
    );
  }
  const { canonicalMembership } = context;
  if (canonicalMembership?.status !== "active" ||
      isExpiredGuest(canonicalMembership.role, canonicalMembership.guest_access_expires_at)) {
    redirect("/");
  }
  const { data: hasPassword, error } = await supabase.rpc(
    "current_user_has_password",
  );
  if (error) throw new Error("Account setup state is unavailable", { cause: error });
  if (canonicalMembership.account_setup_status === "ready" && hasPassword) {
    redirect("/");
  }

  return (
    <WorkspaceAuthShell
      description={t("accountSetupDescription")}
      title={t("completeAccountSetup")}
    >
      <AccountSetupForm
        requiresDisplayName={!canonicalMembership.display_name?.trim()}
        requiresPassword={!hasPassword}
      />
    </WorkspaceAuthShell>
  );
}

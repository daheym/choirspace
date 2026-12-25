import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { LogoutForm } from "@/components/LogoutForm";
import { WorkspaceAuthShell } from "@/components/workspace/WorkspaceAuthShell";
import { getUserAndProfile } from "@/lib/auth";

export default async function InactiveAccountPage() {
  const { status } = await getUserAndProfile({ allowPendingInactive: true });
  const t = await getTranslations("auth");
  const buttons = await getTranslations("buttons");

  if (status === "active") {
    redirect("/");
  }

  if (status === "pending") {
    redirect("/pending-approval");
  }

  const titleKey = status === "rejected"
    ? "accountRejected"
    : status === "blocked"
      ? "accountBlocked"
      : "accountInactive";
  const descriptionKey = status === "rejected"
    ? "rejectedDescription"
    : status === "blocked"
      ? "blockedDescription"
      : "inactiveDescription";

  return (
    <WorkspaceAuthShell description={t(descriptionKey)} title={t(titleKey)}>
      <LogoutForm buttonClassName="min-h-11 rounded-lg bg-[var(--workspace-accent)] px-4 py-2 text-sm font-semibold text-[var(--workspace-on-accent)] disabled:opacity-60">
        {buttons("signOut")}
      </LogoutForm>
    </WorkspaceAuthShell>
  );
}

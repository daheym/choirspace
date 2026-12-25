import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { LogoutForm } from "@/components/LogoutForm";
import { WorkspaceAuthShell } from "@/components/workspace/WorkspaceAuthShell";
import { getUserAndProfile } from "@/lib/auth";
import { resolveInvitationContinuationPath } from "@/lib/onboarding/invitation-continuation";

export default async function PendingApprovalPage() {
  const { status } = await getUserAndProfile({ allowPendingInactive: true });
  const t = await getTranslations("auth");
  const buttons = await getTranslations("buttons");

  if (status === "active") {
    redirect("/");
  }

  if (status !== "pending") {
    redirect("/inactive-account");
  }

  // Reached directly, or by a bookmark from the failing flow. A pending
  // membership that still has an open admin invitation belongs in the
  // invitation flow, not on the generic approval page.
  const invitationContinuation = await resolveInvitationContinuationPath();
  if (invitationContinuation) {
    redirect(invitationContinuation);
  }

  return (
    <WorkspaceAuthShell
      description={t("pendingApprovalDescription")}
      title={t("pendingApproval")}
    >
      <p className="rounded-lg border border-[var(--warning-border)] bg-[var(--workspace-warning-soft)] px-4 py-3 text-sm text-[var(--workspace-warning)]">
        {t("pendingApprovalHint")}
      </p>
      <LogoutForm buttonClassName="mt-5 min-h-11 rounded-lg bg-[var(--workspace-accent)] px-4 py-2 text-sm font-semibold text-[var(--workspace-on-accent)] disabled:opacity-60">
        {buttons("signOut")}
      </LogoutForm>
    </WorkspaceAuthShell>
  );
}

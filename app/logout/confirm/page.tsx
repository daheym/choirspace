import { getTranslations } from "next-intl/server";
import { LogoutForm } from "@/components/LogoutForm";
import { WorkspaceAuthShell } from "@/components/workspace/WorkspaceAuthShell";

// Deliberately read-only, including when reached through an invalid recovery
// redirect. Cleanup requires the user's same-origin form POST.
export default async function RecoveryLogoutConfirmation() {
  const t = await getTranslations("auth");
  return (
    <WorkspaceAuthShell title={t("resetPassword")} description={t("recoverySessionInvalid")}>
      <LogoutForm action="/logout?recoveryInvalid=true" buttonClassName="w-full rounded-lg bg-teal-700 px-4 py-3 font-semibold text-white hover:bg-teal-800">
        {t("recoveryCleanupAction")}
      </LogoutForm>
    </WorkspaceAuthShell>
  );
}

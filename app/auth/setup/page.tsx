import { getTranslations } from "next-intl/server";
import { InvitationSessionHandler } from "@/components/InvitationSessionHandler";
import { WorkspaceAuthShell } from "@/components/workspace/WorkspaceAuthShell";

export const dynamic = "force-dynamic";

export default async function SetupLinkPage() {
  const t = await getTranslations("auth");
  return (
    <WorkspaceAuthShell title={t("finishAccountSetup")}>
      <InvitationSessionHandler
        messages={{
          backToSignIn: t("backToSignIn"),
          checking: t("openingSetupLink"),
          confirm: t("confirmSetupLinkDescription"),
          confirming: t("confirmingSecureLink"),
          continue: t("continueSecureLink"),
          invalid: t("setupLinkInvalid"),
          singleUseHint: t("emailActionSingleUseHint"),
        }}
        setupOnly
      />
    </WorkspaceAuthShell>
  );
}

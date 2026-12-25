import type { Metadata } from "next";
import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { InvitationSessionHandler } from "@/components/InvitationSessionHandler";
import { WorkspaceAuthShell } from "@/components/workspace/WorkspaceAuthShell";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("auth");
  return { title: t("acceptingInvitation") };
}

export default async function InvitationPage() {
  const t = await getTranslations("auth");

  return (
    <WorkspaceAuthShell title={t("acceptingInvitation")}>
      <Suspense fallback={null}>
        <InvitationSessionHandler
          messages={{
            backToSignIn: t("backToSignIn"),
            checking: t("acceptingInvitationDescription"),
            confirm: t("confirmInvitationDescription"),
            confirming: t("confirmingSecureLink"),
            continue: t("continueSecureLink"),
            invalid: t("invitationInvalid"),
            singleUseHint: t("emailActionSingleUseHint"),
          }}
        />
      </Suspense>
    </WorkspaceAuthShell>
  );
}

import type { Metadata } from "next";
import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { RecoverySessionHandler } from "@/components/RecoverySessionHandler";
import { WorkspaceAuthShell } from "@/components/workspace/WorkspaceAuthShell";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("auth");

  return { title: t("resetPassword") };
}

export default async function RecoveryRedirectPage({
  searchParams,
}: {
  searchParams: Promise<{ recovery_intent?: string | string[] }>;
}) {
  const t = await getTranslations("auth");
  const parameters = await searchParams;
  const recoveryIntent = typeof parameters.recovery_intent === "string"
    ? parameters.recovery_intent : null;

  return (
    <WorkspaceAuthShell title={t("checkingRecoveryLink")}>
      <Suspense fallback={null}>
        <RecoverySessionHandler
          recoveryIntent={recoveryIntent}
          messages={{
            backToSignIn: t("backToSignIn"),
            checking: t("checkingRecoveryLinkDescription"),
            confirm: t("confirmRecoveryLinkDescription"),
            codeFallback: t("recoveryCodeFallback"),
            requestFresh: t("recoveryAppEmailRequired"),
            requestLink: t("sendPasswordReset"),
            confirming: t("confirmingSecureLink"),
            continue: t("continueSecureLink"),
            invalid: t("invalidRecoveryLink"),
            singleUseHint: t("emailActionSingleUseHint"),
          }}
        />
      </Suspense>
    </WorkspaceAuthShell>
  );
}

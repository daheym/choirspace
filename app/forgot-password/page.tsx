import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { ForgotPasswordForm } from "@/components/ForgotPasswordForm";
import { WorkspaceAuthShell } from "@/components/workspace/WorkspaceAuthShell";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("auth");

  return { title: t("forgotPassword") };
}

export default async function ForgotPasswordPage() {
  const t = await getTranslations("auth");

  return (
    <WorkspaceAuthShell
      description={t("forgotPasswordDescription")}
      title={t("forgotPassword")}
    >
      <ForgotPasswordForm />
      <p className="mt-5 text-center text-sm text-[var(--workspace-text-muted)]">
        <Link
          className="font-semibold text-[var(--workspace-accent-text)]"
          href="/login"
        >
          {t("backToSignIn")}
        </Link>
      </p>
    </WorkspaceAuthShell>
  );
}

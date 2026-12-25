import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { WorkspaceAuthShell } from "@/components/workspace/WorkspaceAuthShell";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("auth");

  return {
    title: t("register"),
    description: t("registrationRequiresInvitation"),
  };
}

export default async function OrganizationRegistrationPage() {
  const t = await getTranslations("auth");

  return (
    <WorkspaceAuthShell
      description={t("registrationRequiresInvitation")}
      title={t("register")}
    >
      <p className="mt-5 text-center text-sm text-[var(--workspace-text-muted)]">
        {t("alreadyHaveAccount")} {" "}
        <Link className="font-semibold text-[var(--workspace-accent-text)]" href="/login">
          {t("signIn")}
        </Link>
      </p>
    </WorkspaceAuthShell>
  );
}

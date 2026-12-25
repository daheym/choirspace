import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { BackLink } from "@/components/BackLink";
import { LegalFooter } from "@/components/LegalFooter";
import { ObfuscatedEmail } from "@/components/ObfuscatedEmail";
import { WorkspacePageHeader } from "@/components/workspace/Workspace";
import { PRODUCT_NAME } from "@/config/product";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("legal.privacy");

  return {
    title: t("title"),
  };
}

export default async function DatenschutzPage() {
  const t = await getTranslations("legal");
  const email = process.env.OPERATOR_CONTACT_EMAIL;
  const details = process.env.OPERATOR_PRIVACY_URL;

  return (
    <main className="min-h-screen bg-[var(--workspace-bg)] px-4 py-8 sm:px-6 sm:py-10">
      <div className="mx-auto w-full max-w-3xl space-y-5">
        <BackLink href="/login">{t("backToLogin")}</BackLink>
        <WorkspacePageHeader eyebrow={PRODUCT_NAME} title={t("privacy.title")} />
        <article className="divide-y divide-[var(--workspace-border)] overflow-hidden rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] shadow-[var(--workspace-shadow)]">
        <LegalSection title={t("privacy.platformPurposeTitle")}>
          <p>{t("privacy.platformPurposeText")}</p>
        </LegalSection>

        <LegalSection title={t("privacy.processedDataTitle")}>
          <p>{t("privacy.processedDataAccountText")}</p>
          <p>{t("privacy.processedDataUsageText")}</p>
        </LegalSection>

        <LegalSection title={t("privacy.engagementTitle")}>
          <p>{t("privacy.engagementText")}</p>
        </LegalSection>

        <LegalSection title={t("privacy.providersTitle")}>
          <p>{t("privacy.providersText")}</p>
        </LegalSection>

        <LegalSection title={t("privacy.storageTitle")}>
          <p>{t("privacy.storageRequiredText")}</p>
          <p>{t("privacy.storageOptionalText")}</p>
        </LegalSection>

        <LegalSection title={t("privacy.contactTitle")}>
          <p>{email ? <ObfuscatedEmail email={email} /> : t("detailsMissing")}</p>
          {details && <a className="underline" href={details}>{t("operatorPolicy")}</a>}
        </LegalSection>
        </article>
        <LegalFooter className="pb-0" />
      </div>
    </main>
  );
}

function LegalSection({
  children,
  title,
}: {
  children: React.ReactNode;
  title: string;
}) {
  return (
    <section className="space-y-2 p-5 sm:p-6">
      <h2 className="text-lg font-semibold text-[var(--workspace-text)]">{title}</h2>
      <div className="space-y-2 text-sm leading-6 text-[var(--workspace-text-muted)]">{children}</div>
    </section>
  );
}

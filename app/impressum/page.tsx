import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { BackLink } from "@/components/BackLink";
import { LegalFooter } from "@/components/LegalFooter";
import { ObfuscatedEmail } from "@/components/ObfuscatedEmail";
import { WorkspacePageHeader } from "@/components/workspace/Workspace";
import { PRODUCT_NAME } from "@/config/product";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("legal.imprint");

  return {
    title: t("title"),
  };
}

export default async function ImpressumPage() {
  const t = await getTranslations("legal");
  const email = process.env.OPERATOR_CONTACT_EMAIL;
  const details = process.env.OPERATOR_LEGAL_URL;

  return (
    <main className="min-h-screen bg-[var(--workspace-bg)] px-4 py-8 sm:px-6 sm:py-10">
      <div className="mx-auto w-full max-w-3xl space-y-5">
        <BackLink href="/login">{t("backToLogin")}</BackLink>
        <WorkspacePageHeader eyebrow={PRODUCT_NAME} title={t("imprint.title")} />
        <article className="divide-y divide-[var(--workspace-border)] overflow-hidden rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] shadow-[var(--workspace-shadow)]">
        <LegalSection title={t("imprint.providerInfo")}>
          <p>{process.env.OPERATOR_NAME || t("detailsMissing")}</p>
          <p className="whitespace-pre-line">{process.env.OPERATOR_ADDRESS}</p>
          {details && <a className="underline" href={details}>{t("operatorLegal")}</a>}
        </LegalSection>

        <LegalSection title={t("imprint.contact")}>
          <p>{email ? <ObfuscatedEmail email={email} /> : t("detailsMissing")}</p>
        </LegalSection>

        <LegalSection title={t("imprint.contentLiabilityTitle")}>
          <p>{t("imprint.contentLiabilityText")}</p>
        </LegalSection>

        <LegalSection title={t("imprint.linkLiabilityTitle")}>
          <p>{t("imprint.linkLiabilityText")}</p>
        </LegalSection>

        <LegalSection title={t("imprint.copyrightTitle")}>
          <p>{t("imprint.copyrightText")}</p>
          <div className="flex flex-col items-start gap-2">
            <a className="underline" href="/licenses/SOURCES.txt">{t("imprint.sources")}</a>
            <a className="underline" href="/licenses/DEPENDENCIES.txt">{t("imprint.notices")}</a>
          </div>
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

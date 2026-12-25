import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { LegalFooter } from "@/components/LegalFooter";
import { PRODUCT_NAME } from "@/config/product";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("maintenance");

  return { title: t("title") };
}

export default async function MaintenancePage() {
  const t = await getTranslations("maintenance");

  return (
    <main className="flex min-h-screen items-center justify-center bg-[var(--workspace-bg)] px-4 py-10">
      <div className="w-full max-w-xl space-y-5 rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-6 shadow-[var(--workspace-shadow)] sm:p-8">
        <p className="text-sm font-semibold uppercase tracking-[0.12em] text-[var(--workspace-accent-text)]">
          {PRODUCT_NAME}
        </p>
        <div className="space-y-3">
          <h1 className="text-2xl font-bold text-[var(--workspace-text)]">
            {t("title")}
          </h1>
          <p className="leading-7 text-[var(--workspace-text-muted)]">
            {t("description")}
          </p>
          <p className="text-sm text-[var(--workspace-text-muted)]">
            {t("retry")}
          </p>
        </div>
        <LegalFooter className="pb-0" />
      </div>
    </main>
  );
}

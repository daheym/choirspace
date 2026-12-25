"use client";

import { useTranslations } from "next-intl";

export function RouteError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const t = useTranslations("states");

  return (
    <main className="mx-auto w-full max-w-3xl space-y-3 px-4 py-8 sm:px-6">
      <p className="text-xs font-bold uppercase tracking-[0.14em] text-[var(--workspace-danger)]">{t("errorEyebrow")}</p>
      <h1 className="text-2xl font-semibold text-[var(--workspace-text)]">{t("errorTitle")}</h1>
      <p className="text-sm leading-6 text-[var(--workspace-text-muted)]">{t("errorDescription")}</p>
      <button className="min-h-11 rounded-lg bg-[var(--workspace-accent)] px-4 py-2 text-sm font-semibold text-[var(--workspace-on-accent)]" onClick={reset}>
        {t("tryAgain")}
      </button>
    </main>
  );
}

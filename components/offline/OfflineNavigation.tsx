"use client";

import { useTranslations } from "next-intl";

export function OfflineNavigation({ organizationId, active }: {
  organizationId: string;
  active: "pieces" | "calendar" | "practice" | "concerts";
}) {
  const t = useTranslations("offline");
  return (
    <nav aria-label={t("navigation.label")} className="grid grid-cols-2 gap-2 border-b sm:flex sm:flex-wrap border-[var(--workspace-border)] pb-3">
      {(["pieces", "calendar", "practice", "concerts"] as const).map((section) => (
        <a
          key={section}
          href={`/o/${organizationId}/${section === "pieces" ? "offline" : section}`}
          aria-current={active === section ? "page" : undefined}
          className={`inline-flex min-h-11 items-center justify-center rounded-lg px-1 sm:px-4 py-2 text-sm font-semibold ${active === section ? "bg-[var(--workspace-accent-soft)] text-[var(--workspace-accent-text)]" : "text-[var(--workspace-text-muted)] hover:bg-[var(--workspace-surface-muted)]"}`}
        >
          {t(`navigation.${section}`)}
        </a>
      ))}
    </nav>
  );
}

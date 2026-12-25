"use client";

import { usePathname, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import type { AccessibleEnsemble } from "@/lib/ensemble/accessible-ensembles";
import { replaceEnsembleInScopedPathname } from "@/lib/access/ensemble-route";

export function EnsembleSwitcher({
  ensembles,
  organizationId,
  selectedEnsembleId,
}: {
  ensembles: readonly AccessibleEnsemble[];
  organizationId: string;
  selectedEnsembleId: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const t = useTranslations("ensembleRouting");

  if (ensembles.length <= 1) {
    return null;
  }

  return (
    <div className="flex flex-col gap-2 rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-3 shadow-[var(--workspace-shadow)] sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="text-[0.68rem] font-bold uppercase tracking-[0.12em] text-[var(--workspace-text-muted)]">
          {t("singular")}
        </p>
        <p className="text-sm font-semibold text-[var(--workspace-text)]">
          {t("currentContext")}
        </p>
      </div>
      <select
        aria-label={t("switch")}
        className="min-h-11 w-full rounded-lg border border-[var(--workspace-border-strong)] bg-[var(--workspace-surface-raised)] px-3 py-2 text-sm font-semibold text-[var(--workspace-text)] sm:w-auto sm:max-w-xs"
        defaultValue={selectedEnsembleId}
        onChange={(event) => {
          const selected = ensembles.find(
            (ensemble) => ensemble.id === event.target.value,
          );
          if (selected) {
            router.push(
              replaceEnsembleInScopedPathname(
                pathname,
                organizationId,
                selected.id,
              ),
            );
          }
        }}
      >
        {ensembles.map((ensemble) => (
          <option key={ensemble.id} value={ensemble.id}>
            {formatEnsembleOption(ensemble)}
          </option>
        ))}
      </select>
    </div>
  );
}

function formatEnsembleOption(ensemble: AccessibleEnsemble) {
  if (ensemble.shortName && ensemble.shortName !== ensemble.name) {
    return `${ensemble.name} (${ensemble.shortName})`;
  }

  return ensemble.name;
}

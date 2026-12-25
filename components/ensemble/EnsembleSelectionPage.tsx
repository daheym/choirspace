import Link from "next/link";
import { getTranslations } from "next-intl/server";
import type { AccessibleEnsemble } from "@/lib/ensemble/accessible-ensembles";
import {
  WorkspaceEmptyState,
  WorkspacePage,
  WorkspacePageHeader,
} from "@/components/workspace/Workspace";
import { WorkspaceIcon } from "@/components/workspace/WorkspaceIcon";
import { buildOrganizationScopedPath } from "@/lib/access/organization-route";
import { buildEnsembleScopedPath } from "@/lib/access/ensemble-route";

export async function EnsembleSelectionPage({
  ensembles,
  organizationId,
  destinationSegments = [],
  showOwnerSetup = false,
}: {
  ensembles: readonly AccessibleEnsemble[];
  organizationId: string;
  destinationSegments?: readonly string[];
  showOwnerSetup?: boolean;
}) {
  const t = await getTranslations("ensembleRouting");

  if (showOwnerSetup && ensembles.length === 0) {
    const steps = [
      { label: "branding", path: ["owner", "settings"] },
      { label: "ensembles", path: ["admin", "ensembles"] },
      { label: "members", path: ["admin", "members"] },
    ] as const;
    return (
      <WorkspacePage>
        <WorkspacePageHeader title={t("setup.title")} description={t("setup.description")} />
        <ol className="space-y-3">
          {steps.map(({ label, path }, index) => (
            <li key={label}>
              <Link
                className="flex items-center gap-4 rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-4 hover:border-[var(--workspace-border-strong)]"
                href={buildOrganizationScopedPath(organizationId, path)}
              >
                <span aria-hidden="true" className="text-xl font-bold text-[var(--workspace-accent)]">{index + 1}</span>
                <span className="flex-1 font-semibold">{t(`setup.${label}`)}</span>
                <WorkspaceIcon className="size-5 shrink-0" name="arrowRight" />
              </Link>
            </li>
          ))}
        </ol>
      </WorkspacePage>
    );
  }

  return (
    <WorkspacePage>
      <WorkspacePageHeader
        description={
          ensembles.length > 0
            ? t("selection.description")
            : t("unavailable.description")
        }
        eyebrow={t("plural")}
        title={
          ensembles.length > 0
            ? t("selection.title")
            : t("unavailable.title")
        }
      />
      {ensembles.length > 0 ? (
        <ul className="grid gap-3 sm:grid-cols-2">
          {ensembles.map((ensemble) => (
            <li className="min-w-0" key={ensemble.id}>
              <Link
                className="flex min-h-24 min-w-0 items-center justify-between gap-4 rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-4 shadow-[var(--workspace-shadow)] hover:border-[var(--workspace-border-strong)] hover:bg-[var(--workspace-surface-raised)]"
                href={buildEnsembleScopedPath(organizationId, ensemble.id, destinationSegments)}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-bold text-[var(--workspace-text)]">
                    {ensemble.name}
                  </span>
                  {ensemble.shortName && ensemble.shortName !== ensemble.name ? (
                    <span className="mt-1 block truncate text-sm text-[var(--workspace-text-muted)]">
                      {ensemble.shortName}
                    </span>
                  ) : null}
                </span>
                <WorkspaceIcon
                  className="size-5 shrink-0 text-[var(--workspace-accent)]"
                  name="arrowRight"
                />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <WorkspaceEmptyState icon="users">
          {t("unavailable.askChoirLeader")}
        </WorkspaceEmptyState>
      )}
    </WorkspacePage>
  );
}

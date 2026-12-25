import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import {
  WorkspaceActionLink,
  WorkspaceEmptyState,
  WorkspaceList,
  WorkspacePage,
  WorkspacePageHeader,
} from "@/components/workspace/Workspace";
import { listAccessibleActiveEnsembles } from "@/lib/ensemble/accessible-ensembles";
import {
  buildEnsembleAdminDomainPath,
} from "@/lib/admin-navigation";
import { buildOrganizationScopedPath } from "@/lib/access/organization-route";
import { getAdminRouteContextOrNotFound } from "../../_route-context";

const domains = ["practice", "rehearsals", "settings"] as const;
type EnsembleAdminDomain = (typeof domains)[number];

export default async function EnsembleAdminDomainLauncherPage({
  params,
  searchParams,
}: {
  params: Promise<{ domain: string; organizationId: string }>;
  searchParams: Promise<{ destination?: string; piece_id?: string }>;
}) {
  const [{ domain: rawDomain, organizationId }, search] = await Promise.all([
    params,
    searchParams,
  ]);
  if (!domains.includes(rawDomain as EnsembleAdminDomain)) notFound();
  const domain = rawDomain as EnsembleAdminDomain;
  const destination = resolveDestination(domain, search.destination);
  const forwardedSearch =
    domain === "practice" && destination[0] === "new" && search.piece_id
      ? new URLSearchParams({ piece_id: search.piece_id })
      : undefined;
  const context = await getAdminRouteContextOrNotFound(organizationId);
  const [ensembles, t] = await Promise.all([
    listAccessibleActiveEnsembles(context),
    getTranslations("ensembleAdminLauncher"),
  ]);

  if (ensembles.length === 1) {
    redirect(
      buildEnsembleAdminDomainPath(
        context.organizationId,
        ensembles[0].id,
        domain,
        destination,
        forwardedSearch,
      ),
    );
  }

  return (
    <WorkspacePage>
      <WorkspacePageHeader
        description={t("description", { domain: t(`domains.${domain}`) })}
        title={t("title")}
      />
      {ensembles.length === 0 ? (
        <WorkspaceEmptyState
          actionHref={buildOrganizationScopedPath(context.organizationId, [
            "admin",
            "ensembles",
          ])}
          actionLabel={t("manageEnsembles")}
          icon="music"
        >
          {t("empty")}
        </WorkspaceEmptyState>
      ) : (
        <WorkspaceList>
          {ensembles.map((ensemble) => (
            <li
              className="flex flex-wrap items-center justify-between gap-4 p-4 sm:px-5"
              key={ensemble.id}
            >
              <div className="min-w-0">
                <h2 className="truncate font-bold text-[var(--workspace-text)]">
                  {ensemble.name}
                </h2>
                {ensemble.shortName ? (
                  <p className="mt-1 text-sm text-[var(--workspace-text-muted)]">
                    {ensemble.shortName}
                  </p>
                ) : null}
              </div>
              <WorkspaceActionLink
                href={buildEnsembleAdminDomainPath(
                  context.organizationId,
                  ensemble.id,
                  domain,
                  destination,
                  forwardedSearch,
                )}
                variant="primary"
              >
                {t("open", { domain: t(`domains.${domain}`) })}
              </WorkspaceActionLink>
            </li>
          ))}
        </WorkspaceList>
      )}
    </WorkspacePage>
  );
}

function resolveDestination(
  domain: EnsembleAdminDomain,
  value: string | undefined,
): readonly string[] {
  if (value === "new" && (domain === "practice" || domain === "rehearsals")) {
    return ["new"];
  }
  if (value === "archive" && domain === "rehearsals") return ["archive"];
  return [];
}

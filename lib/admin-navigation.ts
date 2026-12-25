import type { EnabledFeatures } from "@/lib/features";
import { buildOrganizationScopedPath } from "@/lib/access/organization-route";
import {
  buildEnsembleAdminPracticePath,
  buildEnsembleAdminRehearsalsPath,
  buildEnsembleSettingsPath,
} from "@/lib/access/ensemble-route";
import type { WorkspaceIconName } from "@/components/workspace/WorkspaceIcon";
import type { WorkspaceNavGroup } from "@/components/workspace/WorkspaceSideNav";

export type ScopedAdminNavigationGroupKey =
  | "repertoireLearning"
  | "events"
  | "organization";

type ScopedAdminNavigationDefinition = Readonly<{
  ensembleDomain?: "practice" | "rehearsals" | "settings";
  ensembleScopedActiveSegments?: readonly string[];
  ensembleScopedSegments?: readonly string[];
  exact?: boolean;
  feature?: keyof EnabledFeatures;
  /** Section of the Admin side panel. The overview is pinned above them all. */
  group?: ScopedAdminNavigationGroupKey;
  icon: WorkspaceIconName;
  labelKey: string;
  segments: readonly string[];
}>;

export const scopedAdminNavigationDefinitions: readonly ScopedAdminNavigationDefinition[] = [
  { exact: true, icon: "admin", labelKey: "overview", segments: [] },
  { feature: "pieces", group: "repertoireLearning", icon: "music", labelKey: "pieces", segments: ["pieces"] },
  { ensembleDomain: "practice", ensembleScopedSegments: ["admin", "practice"], feature: "practice", group: "repertoireLearning", icon: "headphones", labelKey: "practice", segments: [] },
  { feature: "learning", group: "repertoireLearning", icon: "bookOpen", labelKey: "learning", segments: ["learning"] },
  { ensembleDomain: "rehearsals", ensembleScopedSegments: ["admin", "rehearsals"], feature: "rehearsals", group: "events", icon: "microphone", labelKey: "rehearsals", segments: [] },
  { feature: "calendar", group: "events", icon: "calendar", labelKey: "calendar", segments: ["calendar"] },
  { feature: "concerts", group: "events", icon: "users", labelKey: "concerts", segments: ["concerts"] },
  { group: "events", icon: "playCircle", labelKey: "recordings", segments: ["recordings"] },
  { group: "organization", icon: "users", labelKey: "members", segments: ["members"] },
  { ensembleScopedActiveSegments: ["settings"], group: "organization", icon: "music", labelKey: "ensembles", segments: ["ensembles"] },
  { group: "organization", icon: "settings", labelKey: "settings", segments: ["settings"] },
];

const scopedAdminGroupOrder: readonly ScopedAdminNavigationGroupKey[] = [
  "repertoireLearning",
  "events",
  "organization",
];

export function buildScopedAdminNavigation(
  organizationId: string,
  enabledFeatures: EnabledFeatures,
  activeEnsembleIds: readonly string[] = [],
) {
  return scopedAdminNavigationDefinitions
    .filter((item) => !item.feature || enabledFeatures[item.feature])
    .map((item) => ({
      ensembleScopedActiveSegments: item.ensembleScopedActiveSegments,
      ensembleScopedSegments: item.ensembleScopedSegments,
      exact: item.exact,
      href: item.ensembleDomain
        ? resolveOrganizationAdminEnsembleDomainHref(
            organizationId,
            item.ensembleDomain,
            activeEnsembleIds,
          )
        : buildOrganizationScopedPath(organizationId, [
            "admin",
            ...item.segments,
          ]),
      icon: item.icon,
      labelKey: item.labelKey,
    }));
}

/**
 * The same destinations as {@link buildScopedAdminNavigation}, arranged into the
 * sections the Admin side panel renders. The overview entry is returned
 * separately because it sits above the sections.
 */
export function buildScopedAdminNavigationGroups(
  organizationId: string,
  enabledFeatures: EnabledFeatures,
  /** Memberships awaiting approval, badged on the members entry. */
  pendingMemberCount = 0,
  activeEnsembleIds: readonly string[] = [],
): readonly WorkspaceNavGroup[] {
  const items = buildScopedAdminNavigation(
    organizationId,
    enabledFeatures,
    activeEnsembleIds,
  ).map(
    (item) =>
      item.labelKey === "members" && pendingMemberCount > 0
        ? { ...item, badgeCount: pendingMemberCount }
        : item,
  );
  const groupByLabelKey = new Map(
    scopedAdminNavigationDefinitions.map((item) => [item.labelKey, item.group]),
  );

  return scopedAdminGroupOrder
    .map((key) => ({
      items: items.filter((item) => groupByLabelKey.get(item.labelKey) === key),
      key,
    }))
    .filter((group) => group.items.length > 0);
}

export function buildOrganizationAdminEnsembleLauncherPath(
  organizationId: string,
  domain: "practice" | "rehearsals" | "settings",
) {
  return buildOrganizationScopedPath(organizationId, [
    "admin",
    "ensemble-domain",
    domain,
  ]);
}

export function resolveOrganizationAdminEnsembleDomainHref(
  organizationId: string,
  domain: "practice" | "rehearsals" | "settings",
  activeEnsembleIds: readonly string[],
) {
  if (activeEnsembleIds.length !== 1) {
    return buildOrganizationAdminEnsembleLauncherPath(organizationId, domain);
  }

  return buildEnsembleAdminDomainPath(
    organizationId,
    activeEnsembleIds[0],
    domain,
  );
}

export function buildEnsembleAdminDomainPath(
  organizationId: string,
  ensembleId: string,
  domain: "practice" | "rehearsals" | "settings",
  segments: readonly string[] = [],
  searchParams?: URLSearchParams,
) {
  if (domain === "practice") {
    return buildEnsembleAdminPracticePath(
      organizationId,
      ensembleId,
      segments,
      searchParams,
    );
  }
  if (domain === "rehearsals") {
    return buildEnsembleAdminRehearsalsPath(
      organizationId,
      ensembleId,
      segments,
      searchParams,
    );
  }
  return buildEnsembleSettingsPath(organizationId, ensembleId);
}

export function scopedAdminOverviewItem(organizationId: string) {
  return {
    exact: true,
    href: buildOrganizationScopedPath(organizationId, ["admin"]),
    icon: "admin" as const,
    labelKey: "overview",
  };
}

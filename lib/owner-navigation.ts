import { buildOrganizationScopedPath } from "@/lib/access/organization-route";
import type { WorkspaceIconName } from "@/components/workspace/WorkspaceIcon";
import type { WorkspaceNavGroup } from "@/components/workspace/WorkspaceSideNav";

export type ScopedOwnerNavigationGroupKey = "organization";

type ScopedOwnerNavigationDefinition = Readonly<{
  exact?: boolean;
  /** Section of the Owner side panel. The overview is pinned above them all. */
  group?: ScopedOwnerNavigationGroupKey;
  icon: WorkspaceIconName;
  labelKey: string;
  segments: readonly string[];
}>;

export const scopedOwnerNavigationDefinitions: readonly ScopedOwnerNavigationDefinition[] = [
  { exact: true, icon: "target", labelKey: "ownerOverview", segments: [] },
  { group: "organization", icon: "users", labelKey: "ownerMembers", segments: ["members"] },
  { group: "organization", icon: "settings", labelKey: "ownerSettings", segments: ["settings"] },
];

const scopedOwnerGroupOrder: readonly ScopedOwnerNavigationGroupKey[] = [
  "organization",
];

export function buildScopedOwnerNavigation(organizationId: string) {
  return scopedOwnerNavigationDefinitions.map((item) => ({
    exact: item.exact,
    href: buildOrganizationScopedPath(organizationId, [
      "owner",
      ...item.segments,
    ]),
    icon: item.icon,
    labelKey: item.labelKey,
  }));
}

/**
 * The same destinations as {@link buildScopedOwnerNavigation}, arranged into the
 * sections the Owner side panel renders. The overview entry is returned
 * separately because it sits above the sections.
 */
export function buildScopedOwnerNavigationGroups(
  organizationId: string,
): readonly WorkspaceNavGroup[] {
  const items = buildScopedOwnerNavigation(organizationId);
  const groupByLabelKey = new Map(
    scopedOwnerNavigationDefinitions.map((item) => [item.labelKey, item.group]),
  );

  return scopedOwnerGroupOrder
    .map((key) => ({
      items: items.filter((item) => groupByLabelKey.get(item.labelKey) === key),
      key,
    }))
    .filter((group) => group.items.length > 0);
}

export function scopedOwnerOverviewItem(organizationId: string) {
  return {
    exact: true,
    href: buildOwnerRootPath(organizationId),
    icon: "target" as const,
    labelKey: "ownerOverview",
  };
}

export function buildOwnerRootPath(organizationId: string) {
  return buildOrganizationScopedPath(organizationId, ["owner"]);
}

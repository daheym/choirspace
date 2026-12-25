import { parseOrganizationRouteId } from "@/lib/access/organization-route";

export const REQUEST_PATHNAME_HEADER = "x-choirspace-request-pathname";

export function isPublicOrganizationRegistrationPathname(
  pathname: string | null,
) {
  const match = pathname?.match(/^\/o\/([^/]+)\/register$/u);
  return Boolean(match && parseOrganizationRouteId(match[1]).ok);
}

const organizationSectionTitleKeys = new Set([
  "calendar",
  "concerts",
  "learning",
  "pieces",
  "practice",
  "profile",
  "recordings",
  "rehearsals",
] as const);

export type OrganizationSectionTitleKey =
  | "calendar"
  | "concerts"
  | "learning"
  | "pieces"
  | "practice"
  | "profile"
  | "recordings"
  | "rehearsals";

export function isExplicitOrganizationRoutePathname(
  pathname: string | null,
) {
  return pathname === "/o" || pathname?.startsWith("/o/") === true;
}

export type OrganizationWorkspaceArea = "member" | "admin" | "owner";

/**
 * Which workspace the request is inside. This chooses the presentation shell
 * (member navigation versus an Admin or Owner side panel) and nothing else:
 * authority is always resolved from a fresh membership check per route.
 */
export function getOrganizationWorkspaceArea(
  pathname: string | null,
  organizationId: string,
): OrganizationWorkspaceArea {
  const organizationRoot = `/o/${organizationId}`;

  for (const area of ["owner", "admin"] as const) {
    const areaRoot = `${organizationRoot}/${area}`;
    if (pathname === areaRoot || pathname?.startsWith(`${areaRoot}/`)) {
      return area;
    }
  }

  if (/^\/e\/[0-9a-f-]+\/(?:admin|settings)(?:\/|$)/u.test(
    pathname?.slice(organizationRoot.length) ?? "",
  )) {
    return "admin";
  }

  return "member";
}

export function getOrganizationSectionTitleKey(
  pathname: string | null,
  organizationId: string,
): OrganizationSectionTitleKey | null {
  const organizationRoot = `/o/${organizationId}`;
  if (!pathname?.startsWith(`${organizationRoot}/`)) {
    return null;
  }

  const section = pathname.slice(organizationRoot.length + 1).split("/", 1)[0];
  return organizationSectionTitleKeys.has(section as OrganizationSectionTitleKey)
    ? (section as OrganizationSectionTitleKey)
    : null;
}

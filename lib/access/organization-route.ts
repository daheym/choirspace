import { ORGANIZATION_SETTINGS_ID } from "@/lib/organization/constants";

const nonCanonicalOrganizationRouteIdPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type CanonicalOrganizationRouteId = typeof ORGANIZATION_SETTINGS_ID;

export type OrganizationRouteIdParseResult =
  | Readonly<{
      ok: true;
      organizationId: CanonicalOrganizationRouteId;
    }>
  | Readonly<{
      ok: false;
      reason: "malformed" | "noncanonical";
    }>;

export class OrganizationRouteIdError extends TypeError {
  constructor(readonly reason: "malformed" | "noncanonical") {
    super("A canonical organization route ID is required.");
    this.name = "OrganizationRouteIdError";
  }
}

export function parseOrganizationRouteId(
  value: string,
): OrganizationRouteIdParseResult {
  if (value === ORGANIZATION_SETTINGS_ID) {
    return {
      ok: true,
      organizationId: value,
    };
  }

  const trimmed = value.trim();
  return {
    ok: false,
    reason: nonCanonicalOrganizationRouteIdPattern.test(trimmed)
      ? "noncanonical"
      : "malformed",
  };
}

export function serializeOrganizationRouteId(value: string) {
  const parsed = parseOrganizationRouteId(value);
  if (!parsed.ok) {
    throw new OrganizationRouteIdError(parsed.reason);
  }

  return parsed.organizationId;
}

export function buildOrganizationRootPath(organizationId: string) {
  return `/o/${serializeOrganizationRouteId(organizationId)}` as const;
}

export function buildOrganizationScopedPath(
  organizationId: string,
  segments: readonly string[] = [],
  searchParams?: URLSearchParams,
) {
  const root = buildOrganizationRootPath(organizationId);
  const serializedSegments = segments.map(serializeInternalRouteSegment);
  const pathname = serializedSegments.length > 0
    ? `${root}/${serializedSegments.join("/")}`
    : root;
  const query = searchParams?.toString();

  return query ? `${pathname}?${query}` : pathname;
}

export function parseOrganizationScopedPathname(pathname: string) {
  const match = pathname.match(/^\/o\/([^/]+)(\/.*)?$/u);
  if (!match) return null;
  const organization = parseOrganizationRouteId(match[1]);
  if (!organization.ok) return null;
  return {
    organizationId: organization.organizationId,
    suffix: match[2] ?? "",
  } as const;
}

function serializeInternalRouteSegment(segment: string) {
  if (
    !segment ||
    segment.trim() !== segment ||
    segment === "." ||
    segment === ".." ||
    /[\u0000-\u001f\u007f/\\?#:%]/u.test(segment)
  ) {
    throw new TypeError("A safe internal organization route segment is required.");
  }

  return encodeURIComponent(segment);
}

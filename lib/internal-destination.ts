import {
  parseOrganizationRouteId,
  type CanonicalOrganizationRouteId,
} from "@/lib/access/organization-route";

const INTERNAL_DESTINATION_ORIGIN = "https://internal.choirspace.invalid";
const AUTHENTICATION_LOOP_PATHS = [
  "/login",
  "/register",
  "/logout",
  "/auth/callback",
] as const;

type InternalDestinationBase = Readonly<{
  accepted: boolean;
  path: string;
  pathname: string;
  search: string;
}>;

export type InternalDestination =
  | (InternalDestinationBase &
      Readonly<{ kind: "legacy"; organizationId: null }>)
  | (InternalDestinationBase &
      Readonly<{
        kind: "organization";
        organizationId: CanonicalOrganizationRouteId;
      }>);

type InternalDestinationOptions = Readonly<{
  fallback?: string;
  preventAuthenticationLoop?: boolean;
}>;

export function parseInternalDestination(
  value: string | null | undefined,
  options: InternalDestinationOptions = {},
): InternalDestination {
  const parsedFallback = parseCandidate(options.fallback ?? "/", false);
  const fallback = parsedFallback
    ? Object.freeze({ ...parsedFallback, accepted: false })
    : createLegacyDestination("/", false);
  const parsed = parseCandidate(
    value,
    options.preventAuthenticationLoop ?? false,
  );

  return parsed ?? fallback;
}

export function getSafeInternalPath(
  value: string | null | undefined,
  fallback = "/",
) {
  return parseInternalDestination(value, { fallback }).path;
}

export function getSafeAuthenticationDestination(
  value: string | null | undefined,
  fallback = "/",
) {
  return parseInternalDestination(value, {
    fallback,
    preventAuthenticationLoop: true,
  });
}

function parseCandidate(
  value: string | null | undefined,
  preventAuthenticationLoop: boolean,
): InternalDestination | null {
  if (
    !value ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    value.startsWith("/\\") ||
    value.includes("\\") ||
    value.includes("#") ||
    /[\u0000-\u001f\u007f]/u.test(value) ||
    /%(?![0-9a-f]{2})/iu.test(value)
  ) {
    return null;
  }

  try {
    const url = new URL(value, INTERNAL_DESTINATION_ORIGIN);
    const decodedPathname = decodePathForValidation(url.pathname);
    const decodedSearch = decodeURIComponent(url.search);

    if (
      url.origin !== INTERNAL_DESTINATION_ORIGIN ||
      url.hash ||
      !url.pathname.startsWith("/") ||
      url.pathname.startsWith("//") ||
      decodedPathname.startsWith("//") ||
      decodedPathname.includes("\\") ||
      decodedPathname
        .split("/")
        .some((segment) => segment === "." || segment === "..") ||
      /[\u0000-\u001f\u007f]/u.test(decodedPathname) ||
      /[\u0000-\u001f\u007f]/u.test(decodedSearch) ||
      (preventAuthenticationLoop &&
        AUTHENTICATION_LOOP_PATHS.some((path) =>
          matchesRoute(url.pathname, path),
        ))
    ) {
      return null;
    }

    const path = `${url.pathname}${url.search}`;
    const scopedMatch = url.pathname.match(/^\/o\/([^/]+)(?:\/|$)/u);
    if (!scopedMatch) {
      return createLegacyDestination(path, true, url.pathname, url.search);
    }

    const parsedOrganizationId = parseOrganizationRouteId(scopedMatch[1]);
    if (!parsedOrganizationId.ok) {
      return null;
    }

    return Object.freeze({
      accepted: true,
      kind: "organization" as const,
      organizationId: parsedOrganizationId.organizationId,
      path,
      pathname: url.pathname,
      search: url.search,
    });
  } catch {
    return null;
  }
}

function decodePathForValidation(pathname: string) {
  let decoded = pathname;
  for (let index = 0; index < 2; index += 1) {
    const nextDecoded = decodeURIComponent(decoded);
    if (nextDecoded === decoded) {
      break;
    }
    decoded = nextDecoded;
  }
  return decoded;
}

function createLegacyDestination(
  path: string,
  accepted: boolean,
  pathname = path,
  search = "",
): InternalDestination {
  return Object.freeze({
    accepted,
    kind: "legacy" as const,
    organizationId: null,
    path,
    pathname,
    search,
  });
}

function matchesRoute(pathname: string, route: string) {
  return pathname === route || pathname.startsWith(`${route}/`);
}

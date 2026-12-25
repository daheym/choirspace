import { getSafeAuthenticationDestination } from "@/lib/internal-destination";

export function buildLegacyMemberDestination(
  segments: readonly string[],
  searchParams?: URLSearchParams,
) {
  if (
    segments.some(
      (segment) =>
        !segment ||
        segment.trim() !== segment ||
        segment === "." ||
        segment === ".." ||
        /[\u0000-\u001f\u007f/\\?#:%]/u.test(segment),
    )
  ) {
    throw new TypeError("A safe legacy member route segment is required.");
  }

  const encodedSegments = segments.map((segment) => encodeURIComponent(segment));
  const pathname = `/${encodedSegments.join("/")}`;
  const query = searchParams?.toString();
  const candidate = query ? `${pathname}?${query}` : pathname;
  const parsed = getSafeAuthenticationDestination(candidate, "");

  if (
    !parsed.accepted ||
    parsed.kind !== "legacy" ||
    !isLegacyMemberRoutePathname(parsed.pathname)
  ) {
    throw new TypeError("A known legacy member destination is required.");
  }

  return parsed.path;
}

export function isLegacyMemberRoutePathname(pathname: string) {
  if (/%|\\|[\u0000-\u001f\u007f]/u.test(pathname)) {
    return false;
  }

  return [
    /^\/$/u,
    /^\/calendar(?:\/archive)?$/u,
    /^\/concerts(?:\/archive|\/[^/]+)?$/u,
    /^\/learning(?:\/[^/]+)?$/u,
    /^\/pieces(?:\/[^/]+(?:\/interactive|\/files\/[^/]+\/preview)?)?$/u,
    /^\/practice(?:\/difficult-passages|\/assignments\/[^/]+)?$/u,
    /^\/profile$/u,
    /^\/projects(?:\/archive|\/[^/]+)?$/u,
    /^\/recordings$/u,
    /^\/rehearsals(?:\/archive|\/[^/]+)?$/u,
  ].some((pattern) => pattern.test(pathname));
}

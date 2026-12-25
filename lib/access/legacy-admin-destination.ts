import { getSafeAuthenticationDestination } from "@/lib/internal-destination";

const staticLegacyAdminPaths = new Set([
  "/admin",
  "/admin/calendar",
  "/admin/calendar/batch",
  "/admin/calendar/new",
  "/admin/calendar/retention",
  "/admin/calendar-events",
  "/admin/calendar-events/batch",
  "/admin/calendar-events/new",
  "/admin/calendar-retention",
  "/admin/concerts",
  "/admin/concerts/new",
  "/admin/learning",
  "/admin/learning/new",
  "/admin/members",
  "/admin/members/create",
  "/admin/members/create-guest",
  "/admin/members/invite",
  "/admin/pieces",
  "/admin/pieces/new",
  "/admin/practice",
  "/admin/practice/new",
  "/admin/projects",
  "/admin/projects/new",
  "/admin/recordings",
  "/admin/recordings/new",
  "/admin/rehearsals",
  "/admin/rehearsals/new",
  "/admin/settings",
  "/admin/theme-preview",
]);

const dynamicLegacyAdminPatterns = [
  /^\/admin\/calendar\/[^/]+$/u,
  /^\/admin\/calendar-events\/[^/]+$/u,
  /^\/admin\/concerts\/[^/]+$/u,
  /^\/admin\/learning\/[^/]+$/u,
  /^\/admin\/pieces\/[^/]+$/u,
  /^\/admin\/pieces\/[^/]+\/measure-map$/u,
  /^\/admin\/pieces\/[^/]+\/preview$/u,
  /^\/admin\/pieces\/[^/]+\/preview\/interactive$/u,
  /^\/admin\/pieces\/[^/]+\/preview\/files\/[^/]+\/preview$/u,
  /^\/admin\/practice\/[^/]+$/u,
  /^\/admin\/projects\/[^/]+$/u,
  /^\/admin\/recordings\/[^/]+$/u,
  /^\/admin\/rehearsals\/[^/]+$/u,
  /^\/admin\/rehearsals\/[^/]+\/archive-notes$/u,
] as const;

export function buildLegacyAdminDestination(
  segments: readonly string[] = [],
  searchParams?: URLSearchParams,
) {
  if (segments.some((segment) => !isSafeLegacySegment(segment))) {
    throw new TypeError("A safe legacy Admin route segment is required.");
  }

  const encoded = segments.map((segment) => encodeURIComponent(segment));
  const pathname = `/admin${encoded.length > 0 ? `/${encoded.join("/")}` : ""}`;
  const query = searchParams?.toString();
  const parsed = getSafeAuthenticationDestination(
    query ? `${pathname}?${query}` : pathname,
    "",
  );

  if (
    !parsed.accepted ||
    parsed.kind !== "legacy" ||
    !isLegacyAdminRoutePathname(parsed.pathname)
  ) {
    throw new TypeError("A known legacy Admin destination is required.");
  }

  return parsed.path;
}

export function isLegacyAdminRoutePathname(pathname: string) {
  if (/%|\\|[\u0000-\u001f\u007f]/u.test(pathname)) {
    return false;
  }

  return (
    staticLegacyAdminPaths.has(pathname) ||
    dynamicLegacyAdminPatterns.some((pattern) => pattern.test(pathname))
  );
}

function isSafeLegacySegment(segment: string) {
  return Boolean(
    segment &&
      segment.trim() === segment &&
      segment !== "." &&
      segment !== ".." &&
      !/[\u0000-\u001f\u007f/\\?#:%]/u.test(segment),
  );
}

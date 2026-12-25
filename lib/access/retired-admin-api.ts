export const RETIRED_ADMIN_API_HEADERS = Object.freeze({
  "Cache-Control": "private, no-store, max-age=0, must-revalidate",
  Vary: "Cookie",
});

export function retiredAdminApiResponse() {
  return Response.json(
    { error: "canonical_admin_endpoint_required" },
    { status: 410, headers: RETIRED_ADMIN_API_HEADERS },
  );
}

export function isRetiredAdminApiPath(pathname: string) {
  return /^\/api\/admin\/pieces\/[^/]+\/measure-map\/(?:import|[^/]+)$/u.test(
    pathname,
  );
}

export const RETIRED_MEMBER_API_HEADERS = Object.freeze({
  "Cache-Control": "private, no-store, max-age=0, must-revalidate",
  Vary: "Cookie",
});

export function retiredMemberApiResponse() {
  return Response.json(
    { error: "legacy_member_api_retired" },
    { status: 410, headers: RETIRED_MEMBER_API_HEADERS },
  );
}

export function isRetiredMemberApiPath(pathname: string) {
  return [
    "/api/branding/favicon",
    "/api/member-activity",
    "/api/pwa/offline-data",
  ].includes(pathname);
}

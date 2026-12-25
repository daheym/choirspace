import { ORGANIZATION_SETTINGS_ID } from "@/lib/organization/constants";
import { isCanonicalPwaUuid } from "@/lib/pwa";

const offlineMemberSections = new Set([
  "calendar",
  "concerts",
  "pieces",
  "practice",
  "rehearsals",
]);

export type OfflineRouteKind =
  | "member"
  | "login"
  | "unsupported";

export function classifyOfflinePathname(pathname: string): OfflineRouteKind {
  if (pathname === "/login") return "login";
  if (pathname === "/" || pathname === "/offline") return "member";

  const segments = pathname.split("/").filter(Boolean);
  if (segments[0] !== "o" || segments[1] !== ORGANIZATION_SETTINGS_ID) {
    return "unsupported";
  }
  let offset = 2;
  if (segments[offset] === "e") {
    if (!isCanonicalPwaUuid(segments[offset + 1])) return "unsupported";
    offset += 2;
  }
  if (segments.length === offset) return "member";
  if (offset === 2 && segments.length === 3 && segments[2] === "offline") return "member";
  if (!offlineMemberSections.has(segments[offset])) return "unsupported";
  return segments.includes("admin") ? "unsupported" : "member";
}

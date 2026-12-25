import { redirectLegacyMemberRoute } from "@/lib/access/legacy-member-route";

export default function CalendarArchivePage() {
  return redirectLegacyMemberRoute(["calendar", "archive"]);
}

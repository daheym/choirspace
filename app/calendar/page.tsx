import { redirectLegacyMemberRoute } from "@/lib/access/legacy-member-route";

export default function CalendarPage() {
  return redirectLegacyMemberRoute(["calendar"]);
}

import { redirectLegacyMemberRoute } from "@/lib/access/legacy-member-route";

export default function RecordingsPage() {
  return redirectLegacyMemberRoute(["recordings"]);
}

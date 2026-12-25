import { redirectLegacyMemberRoute } from "@/lib/access/legacy-member-route";

export default function DifficultPassagesPage() {
  return redirectLegacyMemberRoute(["practice", "difficult-passages"]);
}

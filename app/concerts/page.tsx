import { redirectLegacyMemberRoute } from "@/lib/access/legacy-member-route";

export default function ConcertsPage() {
  return redirectLegacyMemberRoute(["concerts"]);
}

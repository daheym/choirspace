import { redirectLegacyMemberRoute } from "@/lib/access/legacy-member-route";

export default function PracticePage() {
  return redirectLegacyMemberRoute(["practice"]);
}

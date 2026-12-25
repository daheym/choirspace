import { redirectLegacyMemberRoute } from "@/lib/access/legacy-member-route";

export default function RehearsalsPage() {
  return redirectLegacyMemberRoute(["rehearsals"]);
}

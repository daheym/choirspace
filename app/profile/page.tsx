import { redirectLegacyMemberRoute } from "@/lib/access/legacy-member-route";

export default function ProfilePage() {
  return redirectLegacyMemberRoute(["profile"]);
}

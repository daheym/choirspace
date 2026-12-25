import { redirectLegacyMemberRoute } from "@/lib/access/legacy-member-route";

export default function RehearsalArchivePage() {
  return redirectLegacyMemberRoute(["rehearsals", "archive"]);
}

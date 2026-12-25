import { redirectLegacyMemberRoute } from "@/lib/access/legacy-member-route";

export default function ConcertArchivePage() {
  return redirectLegacyMemberRoute(["concerts", "archive"]);
}

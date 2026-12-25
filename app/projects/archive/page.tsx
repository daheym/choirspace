import { redirectLegacyMemberRoute } from "@/lib/access/legacy-member-route";

export default function ProjectArchivePage() {
  return redirectLegacyMemberRoute(
    ["concerts", "archive"],
    undefined,
    ["projects", "archive"],
  );
}

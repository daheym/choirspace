import { redirectLegacyMemberRoute } from "@/lib/access/legacy-member-route";

export default function ProjectsPage() {
  return redirectLegacyMemberRoute(["concerts"], undefined, ["projects"]);
}

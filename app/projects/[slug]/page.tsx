import { notFound, redirect } from "next/navigation";
import {
  buildLegacyMemberDestination,
  resolveLegacyMemberRouteContext,
} from "@/lib/access/legacy-member-route";
import { buildOrganizationScopedPath } from "@/lib/access/organization-route";

export default async function ProjectDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const context = await resolveLegacyMemberRouteContext(
    buildLegacyMemberDestination(["projects", slug]),
  );
  const { data: concert } = await context.supabase
    .from("projects")
    .select("id")
    .eq("slug", slug)
    .eq("is_published", true)
    .maybeSingle();

  if (!concert) {
    notFound();
  }

  redirect(
    buildOrganizationScopedPath(context.organizationId, [
      "concerts",
      concert.id,
    ]),
  );
}

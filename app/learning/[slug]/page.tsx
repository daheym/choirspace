import { notFound, redirect } from "next/navigation";
import {
  buildLegacyMemberDestination,
  resolveLegacyMemberRouteContext,
} from "@/lib/access/legacy-member-route";
import { buildOrganizationScopedPath } from "@/lib/access/organization-route";

export default async function LearningResourcePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const context = await resolveLegacyMemberRouteContext(
    buildLegacyMemberDestination(["learning", slug]),
  );

  if (context.choirContext.role === "guest") {
    notFound();
  }

  const { data: resource } = await context.supabase
    .from("learning_resources")
    .select("id, slug")
    .eq("slug", slug)
    .eq("is_visible", true)
    .maybeSingle();

  if (!resource) {
    notFound();
  }

  redirect(
    buildOrganizationScopedPath(context.organizationId, [
      "learning",
      resource.slug,
    ]),
  );
}

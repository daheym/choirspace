import { notFound, redirect } from "next/navigation";
import {
  buildLegacyMemberDestination,
  resolveLegacyMemberRouteContext,
} from "@/lib/access/legacy-member-route";
import { buildOrganizationScopedPath } from "@/lib/access/organization-route";

export default async function InteractivePiecePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const context = await resolveLegacyMemberRouteContext(
    buildLegacyMemberDestination(["pieces", slug, "interactive"]),
  );

  if (context.choirContext.role === "guest") {
    notFound();
  }

  const { data: piece } = await context.supabase
    .from("pieces")
    .select("slug")
    .eq("slug", slug)
    .eq("is_visible", true)
    .maybeSingle();

  if (!piece) {
    notFound();
  }

  redirect(
    buildOrganizationScopedPath(context.organizationId, [
      "pieces",
      piece.slug,
      "interactive",
    ]),
  );
}

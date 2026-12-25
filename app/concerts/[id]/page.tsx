import { notFound, redirect } from "next/navigation";
import {
  buildLegacyMemberDestination,
  resolveLegacyMemberRouteContext,
} from "@/lib/access/legacy-member-route";
import { buildOrganizationScopedPath } from "@/lib/access/organization-route";

export default async function ConcertDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const context = await resolveLegacyMemberRouteContext(
    buildLegacyMemberDestination(["concerts", id]),
  );
  const { data: concert } = await context.supabase
    .from("projects")
    .select("id")
    .eq("id", id)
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

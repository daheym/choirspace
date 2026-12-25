import { notFound, redirect } from "next/navigation";
import {
  buildLegacyMemberDestination,
  resolveLegacyMemberRouteContext,
} from "@/lib/access/legacy-member-route";
import { buildEnsembleRehearsalsPath } from "@/lib/access/ensemble-route";

export default async function RehearsalDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const context = await resolveLegacyMemberRouteContext(
    buildLegacyMemberDestination(["rehearsals", id]),
  );

  if (context.choirContext.role === "guest") {
    notFound();
  }

  const { data: rehearsal } = await context.supabase
    .from("rehearsals")
    .select("id, ensemble_id")
    .eq("id", id)
    .is("member_hidden_at", null)
    .maybeSingle();

  if (
    !rehearsal ||
    !rehearsal.ensemble_id
  ) {
    notFound();
  }

  redirect(
    buildEnsembleRehearsalsPath(
      context.organizationId,
      rehearsal.ensemble_id,
      [rehearsal.id],
    ),
  );
}

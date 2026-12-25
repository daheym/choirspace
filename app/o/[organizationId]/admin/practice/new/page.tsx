import { redirect } from "next/navigation";
import { listAccessibleActiveEnsembles } from "@/lib/ensemble/accessible-ensembles";
import {
  buildEnsembleAdminDomainPath,
  buildOrganizationAdminEnsembleLauncherPath,
} from "@/lib/admin-navigation";
import { getAdminRouteContextOrNotFound } from "../../_route-context";

export default async function LegacyNewAdminPracticeAssignmentPage({ params, searchParams }: {
  params: Promise<{ organizationId: string }>;
  searchParams: Promise<{ piece_id?: string }>;
}) {
  const [{ organizationId }, search] = await Promise.all([params, searchParams]);
  const context = await getAdminRouteContextOrNotFound(organizationId);
  const ensembles = await listAccessibleActiveEnsembles(context);
  if (ensembles.length !== 1) {
    const launcherSearch = new URLSearchParams({ destination: "new" });
    if (search.piece_id) launcherSearch.set("piece_id", search.piece_id);
    redirect(
      `${buildOrganizationAdminEnsembleLauncherPath(
        context.organizationId,
        "practice",
      )}?${launcherSearch}`,
    );
  }
  redirect(
    buildEnsembleAdminDomainPath(
      context.organizationId,
      ensembles[0].id,
      "practice",
      ["new"],
      search.piece_id
        ? new URLSearchParams({ piece_id: search.piece_id })
        : undefined,
    ),
  );
}

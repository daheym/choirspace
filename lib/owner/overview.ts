import "server-only";
import { loadOwnerAdministration } from "@/lib/owner/administration";
import type { OwnerRouteContext } from "@/lib/access/owner-route-context";

export async function loadOwnerOverview(context: OwnerRouteContext) {
  return {
    organization: context.organization,
    administration: await loadOwnerAdministration(context),
  };
}

export type OwnerOverviewModel = Awaited<ReturnType<typeof loadOwnerOverview>>;

import "server-only";

import type { AdminRouteContext } from "@/lib/access/admin-route-context";

export type ManagedEnsemble = Readonly<{
  id: string;
  name: string;
  shortName: string | null;
  sortOrder: number;
  status: "active" | "archived";
}>;

export class EnsembleManagementReadError extends Error {
  constructor() {
    super("Ensemble management data could not be loaded.");
    this.name = "EnsembleManagementReadError";
  }
}

export async function loadManagedEnsembles(
  context: AdminRouteContext,
): Promise<readonly ManagedEnsemble[]> {
  const { data, error } = await context.supabase
    .from("ensembles")
    .select("id, name, short_name, sort_order, status")
    .order("status", { ascending: true })
    .order("sort_order", { ascending: true })
    .order("name", { ascending: true })
    .order("id", { ascending: true });

  if (error || !data) throw new EnsembleManagementReadError();

  return Object.freeze(data.map((ensemble) => {
    if (
      !["active", "archived"].includes(ensemble.status)
    ) {
      throw new EnsembleManagementReadError();
    }

    return Object.freeze({
      id: ensemble.id,
      name: ensemble.name,
      shortName: ensemble.short_name,
      sortOrder: ensemble.sort_order,
      status: ensemble.status as ManagedEnsemble["status"],
    });
  }));
}

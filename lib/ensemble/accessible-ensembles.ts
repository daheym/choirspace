import "server-only";

import { cache } from "react";
import type { OrganizationRouteContext } from "@/lib/access/organization-route-context";
import {
  parseEnsembleRouteId,
  type CanonicalEnsembleRouteId,
} from "@/lib/access/ensemble-route";

export type AccessibleEnsemble = Readonly<{
  id: CanonicalEnsembleRouteId;
  name: string;
  shortName: string | null;
}>;

export class AccessibleEnsemblesError extends Error {
  constructor() {
    super("Accessible Ensembles could not be resolved.");
    this.name = "AccessibleEnsemblesError";
  }
}

/**
 * Returns only active Ensembles exposed by the caller's database authority.
 * RLS lets owners and admins see every active ensemble. Members and guests
 * receive only the ensembles they belong to.
 */
export const listAccessibleActiveEnsembles = cache(
  async (
    context: OrganizationRouteContext,
  ): Promise<readonly AccessibleEnsemble[]> => {
    const { data, error } = await context.supabase
      .from("ensembles")
      .select("id, name, short_name, status")
      .eq("status", "active")
      .order("sort_order", { ascending: true })
      .order("name", { ascending: true })
      .order("id", { ascending: true });

    if (error || !data) {
      throw new AccessibleEnsemblesError();
    }

    return Object.freeze(
      data.map((ensemble) => {
        const parsed = parseEnsembleRouteId(ensemble.id);
        if (
          !parsed.ok ||
          ensemble.status !== "active"
        ) {
          throw new AccessibleEnsemblesError();
        }

        return Object.freeze({
          id: parsed.ensembleId,
          name: ensemble.name,
          shortName: ensemble.short_name,
        });
      }),
    );
  },
);

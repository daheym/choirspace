"use server";

import { loadConcertMode } from "@/lib/concerts/concert-mode-server";
import { canUseOfflineMode } from "@/lib/offline/access";
import { isCanonicalPwaUuid } from "@/lib/pwa";
import { getOrganizationRouteContext } from "@/lib/access/organization-route-context";

export async function loadProfileConcertPreparation(organizationId: string, concertId: string, ensembleId?: string) {
  if (!isCanonicalPwaUuid(concertId) || (ensembleId !== undefined && !isCanonicalPwaUuid(ensembleId))) {
    throw new Error("offline_concert_invalid");
  }
  const context = await getOrganizationRouteContext(organizationId);
  if (!canUseOfflineMode(context.choirContext.role)) throw new Error("offline_concert_forbidden");
  const result = await loadConcertMode(context, concertId, ensembleId);
  if (!result) throw new Error("offline_concert_unavailable");
  return result;
}

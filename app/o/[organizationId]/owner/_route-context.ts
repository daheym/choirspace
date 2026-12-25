import { notFound } from "next/navigation";
import {
  getOwnerRouteContext,
  OwnerRouteContextError,
} from "@/lib/access/owner-route-context";

/**
 * The route only names the organization. Authority is resolved here, freshly,
 * on every request: an active Owner membership of exactly this organization.
 * Administrators and members receive the same 404 as strangers, so the Owner
 * area never confirms its own existence to anyone who may not enter it.
 */
export async function getOwnerRouteContextOrNotFound(organizationId: string) {
  try {
    return await getOwnerRouteContext(organizationId);
  } catch (error) {
    if (error instanceof OwnerRouteContextError) {
      notFound();
    }

    throw error;
  }
}

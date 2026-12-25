import { notFound } from "next/navigation";
import {
  AdminRouteContextError,
  getAdminRouteContext,
} from "@/lib/access/admin-route-context";

export async function getAdminRouteContextOrNotFound(
  organizationId: string,
) {
  try {
    return await getAdminRouteContext(organizationId);
  } catch (error) {
    if (error instanceof AdminRouteContextError) {
      notFound();
    }

    throw error;
  }
}

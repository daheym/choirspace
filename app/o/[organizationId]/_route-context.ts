import { notFound } from "next/navigation";
import {
  getOrganizationRouteContext,
  OrganizationRouteContextError,
} from "@/lib/access/organization-route-context";

export async function getOrganizationRouteContextOrNotFound(
  organizationId: string,
) {
  try {
    return await getOrganizationRouteContext(organizationId);
  } catch (error) {
    if (error instanceof OrganizationRouteContextError) {
      notFound();
    }

    throw error;
  }
}

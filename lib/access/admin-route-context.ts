import "server-only";

import { cache } from "react";
import {
  getOrganizationRouteContext,
  OrganizationRouteContextError,
  type OrganizationRouteContext,
} from "@/lib/access/organization-route-context";
import {
  roleHasCapability,
  type ChoirContext,
} from "@/lib/access/organization-access";
import {
  parseOrganizationRouteId,
  type CanonicalOrganizationRouteId,
} from "@/lib/access/organization-route";

export type AdminChoirContext = ChoirContext & Readonly<{
  role: "owner" | "admin";
}>;

export type AdminRouteContext = Omit<
  OrganizationRouteContext,
  "choirContext"
> & Readonly<{
  choirContext: AdminChoirContext;
}>;

export class AdminRouteContextError extends Error {
  constructor() {
    super("The requested organization administration route is inaccessible.");
    this.name = "AdminRouteContextError";
  }
}

export async function getAdminRouteContext(
  routeOrganizationId: string,
): Promise<AdminRouteContext> {
  const parsed = parseOrganizationRouteId(routeOrganizationId);
  if (!parsed.ok) {
    throw new AdminRouteContextError();
  }

  return getCanonicalAdminRouteContext(parsed.organizationId);
}

const getCanonicalAdminRouteContext = cache(
  async (
    organizationId: CanonicalOrganizationRouteId,
  ): Promise<AdminRouteContext> => {
    let routeContext: OrganizationRouteContext;
    try {
      routeContext = await getOrganizationRouteContext(organizationId);
    } catch (error) {
      if (error instanceof OrganizationRouteContextError) {
        throw new AdminRouteContextError();
      }

      throw error;
    }

    const { choirContext } = routeContext;
    if (
      routeContext.organizationId !== organizationId ||
      choirContext.organizationId !== organizationId ||
      !roleHasCapability(
        choirContext.role,
        "content_management",
      )
    ) {
      throw new AdminRouteContextError();
    }

    return Object.freeze({
      ...routeContext,
      choirContext: choirContext as AdminChoirContext,
    });
  },
);

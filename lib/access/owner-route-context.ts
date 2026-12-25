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

export type OwnerChoirContext = ChoirContext & Readonly<{
  role: "owner";
}>;

export type OwnerRouteContext = Omit<
  OrganizationRouteContext,
  "choirContext"
> & Readonly<{
  choirContext: OwnerChoirContext;
}>;

export class OwnerRouteContextError extends Error {
  constructor() {
    super("The requested organization Owner route is inaccessible.");
    this.name = "OwnerRouteContextError";
  }
}

export async function getOwnerRouteContext(
  routeOrganizationId: string,
): Promise<OwnerRouteContext> {
  const parsed = parseOrganizationRouteId(routeOrganizationId);
  if (!parsed.ok) {
    throw new OwnerRouteContextError();
  }

  return getCanonicalOwnerRouteContext(parsed.organizationId);
}

const getCanonicalOwnerRouteContext = cache(
  async (
    organizationId: CanonicalOrganizationRouteId,
  ): Promise<OwnerRouteContext> => {
    let routeContext: OrganizationRouteContext;
    try {
      routeContext = await getOrganizationRouteContext(organizationId);
    } catch (error) {
      if (error instanceof OrganizationRouteContextError) {
        throw new OwnerRouteContextError();
      }

      throw error;
    }

    const { choirContext } = routeContext;
    if (
      routeContext.organizationId !== organizationId ||
      choirContext.organizationId !== organizationId ||
      choirContext.status !== "active" ||
      choirContext.role !== "owner" ||
      // owner_transfer is the only closed capability that is exclusive to the
      // Owner role, so it doubles as the Owner-exclusive authority probe.
      !roleHasCapability(choirContext.role, "owner_transfer") ||
      !roleHasCapability(
        choirContext.role,
        "organization_settings_management",
      )
    ) {
      throw new OwnerRouteContextError();
    }

    return Object.freeze({
      ...routeContext,
      choirContext: choirContext as OwnerChoirContext,
    });
  },
);

export function isOwnerChoirContext(
  choirContext: ChoirContext,
): choirContext is OwnerChoirContext {
  return (
    choirContext.status === "active" &&
    choirContext.role === "owner" &&
    roleHasCapability(choirContext.role, "owner_transfer")
  );
}

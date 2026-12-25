import "server-only";

import { cache } from "react";
import { getMemberChoirBranding } from "@/lib/organization/get-current-organization";
import { createClient } from "@/lib/supabase/server";
import {
  resolveOrganizationAccess,
  ChoirContextError,
  type ChoirContext,
} from "@/lib/access/organization-access";
import {
  parseOrganizationRouteId,
  type CanonicalOrganizationRouteId,
} from "@/lib/access/organization-route";
import type { OrganizationBranding } from "@/lib/organization/types";
import type { Profile } from "@/types/database";

export type OrganizationRouteContext = Readonly<{
  organizationId: CanonicalOrganizationRouteId;
  organization: OrganizationBranding;
  profile: Profile | null;
  supabase: Awaited<ReturnType<typeof createClient>>;
  choirContext: ChoirContext;
}>;

export class OrganizationRouteContextError extends Error {
  constructor() {
    super("The requested organization is inaccessible.");
    this.name = "OrganizationRouteContextError";
  }
}

export async function getOrganizationRouteContext(
  routeOrganizationId: string,
): Promise<OrganizationRouteContext> {
  const parsed = parseOrganizationRouteId(routeOrganizationId);
  if (!parsed.ok) {
    throw new OrganizationRouteContextError();
  }

  return getCanonicalOrganizationRouteContext(parsed.organizationId);
}

const getCanonicalOrganizationRouteContext = cache(
  async (
    organizationId: CanonicalOrganizationRouteId,
  ): Promise<OrganizationRouteContext> => {
    let choirContext: ChoirContext;
    try {
      choirContext = await resolveOrganizationAccess(organizationId);
    } catch (error) {
      if (error instanceof ChoirContextError) {
        throw new OrganizationRouteContextError();
      }

      throw error;
    }

    if (choirContext.organizationId !== organizationId) {
      throw new OrganizationRouteContextError();
    }

    const supabase = await createClient();
    const [{ data: profile }, organization] = await Promise.all([
      supabase
        .from("profiles")
        .select("*")
        .eq("membership_id", choirContext.membershipId)
        .eq("id", choirContext.userId)
        .maybeSingle(),
      getMemberChoirBranding(choirContext, supabase),
    ]);

    return Object.freeze({
      organizationId,
      organization,
      profile,
      supabase,
      choirContext,
    });
  },
);

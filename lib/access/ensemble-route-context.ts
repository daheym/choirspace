import "server-only";

import { cache } from "react";
import {
  listAccessibleActiveEnsembles,
  type AccessibleEnsemble,
} from "@/lib/ensemble/accessible-ensembles";
import type { OrganizationBranding } from "@/lib/organization/types";
import {
  roleHasCapability,
  type ChoirRole,
} from "@/lib/access/organization-access";
import {
  getOrganizationRouteContext,
  OrganizationRouteContextError,
  type OrganizationRouteContext,
} from "@/lib/access/organization-route-context";
import {
  parseEnsembleRouteId,
  type CanonicalEnsembleRouteId,
} from "@/lib/access/ensemble-route";
import {
  parseOrganizationRouteId,
  type CanonicalOrganizationRouteId,
} from "@/lib/access/organization-route";
import { resolveExactEnsembleParticipation } from "@/lib/ensemble/exact-participation";

export const ENSEMBLE_CAPABILITIES = [
  "ensemble_workspace_read",
  "ensemble_repertoire_management",
  "ensemble_rehearsals_management",
  "ensemble_voice_groups_management",
] as const;

export type EnsembleCapability = (typeof ENSEMBLE_CAPABILITIES)[number];

export type ResolvedOrganizationMembership = Readonly<{
  id: string;
  role: ChoirRole;
  status: "active";
  userId: string;
}>;

export type ResolvedEnsembleMembership = Readonly<{
  ensembleId: CanonicalEnsembleRouteId;
  id: string;
  organizationId: CanonicalOrganizationRouteId;
  organizationMembershipId: string;
  voiceGroupId: string | null;
}>;

export type EnsembleRouteContext = Readonly<{
  accessibleEnsembles: readonly AccessibleEnsemble[];
  capabilities: readonly EnsembleCapability[];
  ensemble: AccessibleEnsemble;
  ensembleId: CanonicalEnsembleRouteId;
  ensembleMembership: ResolvedEnsembleMembership | null;
  organization: OrganizationBranding;
  organizationContext: OrganizationRouteContext;
  organizationId: CanonicalOrganizationRouteId;
  organizationMembership: ResolvedOrganizationMembership;
  role: ChoirRole;
}>;

export class EnsembleRouteContextError extends Error {
  constructor() {
    super("The requested Ensemble workspace is inaccessible.");
    this.name = "EnsembleRouteContextError";
  }
}

export function ensembleRoleHasCapability(
  role: ChoirRole,
  capability: EnsembleCapability,
) {
  if (capability === "ensemble_workspace_read") {
    return true;
  }

  if (
    capability === "ensemble_repertoire_management" ||
    capability === "ensemble_rehearsals_management"
  ) {
    return roleHasCapability(role, "content_management");
  }

  return roleHasCapability(role, "voice_groups_management");
}

export async function getEnsembleRouteContext(
  routeOrganizationId: string,
  routeEnsembleId: string,
  requiredCapability: EnsembleCapability = "ensemble_workspace_read",
): Promise<EnsembleRouteContext> {
  const organization = parseOrganizationRouteId(routeOrganizationId);
  if (!organization.ok) {
    throw new EnsembleRouteContextError();
  }

  return getCanonicalEnsembleRouteContext(
    organization.organizationId,
    routeEnsembleId,
    requiredCapability,
  );
}

const getCanonicalEnsembleRouteContext = cache(
  async (
    organizationId: CanonicalOrganizationRouteId,
    routeEnsembleId: string,
    requiredCapability: EnsembleCapability,
  ): Promise<EnsembleRouteContext> => {
    let organizationContext: OrganizationRouteContext;
    try {
      organizationContext = await getOrganizationRouteContext(organizationId);
    } catch (error) {
      if (error instanceof OrganizationRouteContextError) {
        throw new EnsembleRouteContextError();
      }

      throw error;
    }

    const parsedEnsemble = parseEnsembleRouteId(routeEnsembleId);
    if (!parsedEnsemble.ok) {
      throw new EnsembleRouteContextError();
    }
    const ensembleId = parsedEnsemble.ensembleId;

    const role = organizationContext.choirContext.role;
    if (!ensembleRoleHasCapability(role, requiredCapability)) {
      throw new EnsembleRouteContextError();
    }

    const accessibleEnsembles = await listAccessibleActiveEnsembles(
      organizationContext,
    );
    const ensemble = accessibleEnsembles.find(
      (candidate) => candidate.id === ensembleId,
    );
    if (!ensemble) {
      throw new EnsembleRouteContextError();
    }

    const ensembleMembership = await resolveExactEnsembleMembership(
      organizationContext,
      ensembleId,
    );
    const capabilities = ENSEMBLE_CAPABILITIES.filter((capability) =>
      ensembleRoleHasCapability(role, capability),
    );

    return Object.freeze({
      accessibleEnsembles,
      capabilities: Object.freeze(capabilities),
      ensemble,
      ensembleId,
      ensembleMembership,
      organization: organizationContext.organization,
      organizationContext,
      organizationId,
      organizationMembership: Object.freeze({
        id: organizationContext.choirContext.membershipId,
        role,
        status: organizationContext.choirContext.status,
        userId: organizationContext.choirContext.userId,
      }),
      role,
    });
  },
);

async function resolveExactEnsembleMembership(
  context: OrganizationRouteContext,
  ensembleId: CanonicalEnsembleRouteId,
): Promise<ResolvedEnsembleMembership | null> {
  const role = context.choirContext.role;

  const { data, error } = await context.supabase
    .from("ensemble_memberships")
    .select(
      "id, organization_membership_id, ensemble_id, voice_group_id",
    )
    .eq("organization_membership_id", context.choirContext.membershipId)
    .eq("ensemble_id", ensembleId)
    .maybeSingle();

  if (error) {
    throw new EnsembleRouteContextError();
  }

  try {
    // Owners and admins manage the whole choir, so an absent
    // participant association is valid. When one exists, musical contexts use
    // its exact Ensemble-local Voice Group like any other participant.
    return resolveExactEnsembleParticipation({
      ensembleId,
      organizationId: context.organizationId,
      organizationMembershipId: context.choirContext.membershipId,
      role,
      row: data,
    });
  } catch {
    throw new EnsembleRouteContextError();
  }
}

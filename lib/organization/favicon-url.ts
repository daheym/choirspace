import "server-only";

import { createHash } from "node:crypto";
import type { OrganizationBranding } from "@/lib/organization/types";
import { serializeOrganizationRouteId } from "@/lib/access/organization-route";

export function buildScopedBrandingFaviconPath(organizationId: string) {
  return `/api/o/${serializeOrganizationRouteId(organizationId)}/branding/favicon` as const;
}

export function getScopedBrandingFaviconUrl(
  organizationId: string,
  organization: OrganizationBranding,
) {
  const canonicalOrganizationId = serializeOrganizationRouteId(organizationId);
  if (organization.id !== canonicalOrganizationId) {
    throw new TypeError("Scoped branding must match the route organization.");
  }

  const version = faviconVersion(
    `${canonicalOrganizationId}:${organization.updatedAt ?? "unversioned"}`,
  );

  return `${buildScopedBrandingFaviconPath(canonicalOrganizationId)}?v=${version}` as const;
}

function faviconVersion(source: string) {
  return createHash("sha256").update(source).digest("hex").slice(0, 16);
}

import "server-only";

import {
  requireValidatedAdminReadContext,
} from "@/lib/admin/read-context";
import type { AdminRouteContext } from "@/lib/access/admin-route-context";

export type AdminOrganizationSettingsModel = Readonly<{
  organization: Readonly<{
    locale: string | null;
    logoPath: string | null;
    logoUrl: string | null;
    name: string;
    shortName: string | null;
    timezone: string | null;
    updatedAt: string | null;
  }>;
  organizationId: string;
}>;

export async function loadAdminOrganizationSettings(
  context: AdminRouteContext,
): Promise<AdminOrganizationSettingsModel> {
  const organizationId = requireValidatedAdminReadContext(context);
  if (
    context.organizationId !== organizationId ||
    context.organization.id !== organizationId
  ) {
    throw new Error("The organization presentation does not match the Admin route.");
  }

  return Object.freeze({
    organization: Object.freeze({
      locale: context.organization.locale,
      logoPath: context.organization.logoPath,
      logoUrl: context.organization.logoUrl,
      name: context.organization.name,
      shortName: context.organization.shortName,
      timezone: context.organization.timezone,
      updatedAt: context.organization.updatedAt,
    }),
    organizationId,
  });
}

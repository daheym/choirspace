import "server-only";

import { ORGANIZATION_SETTINGS_ID } from "@/lib/organization/constants";
import { resolveOrganizationAccess } from "@/lib/access/organization-access";

export {
  ChoirContextError,
  type OrganizationCapability,
  type ChoirContext,
  type ChoirRole,
} from "@/lib/access/organization-access";

export function resolveChoirContext() {
  return resolveOrganizationAccess(ORGANIZATION_SETTINGS_ID);
}

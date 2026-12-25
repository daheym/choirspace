import "server-only";

import { ACCOUNT_DELETION_PENDING_PATH, isAccountDeletionPending } from "@/lib/account-deletion/pending-lock";
import { getSafeAuthenticationDestination } from "@/lib/internal-destination";
import { buildOrganizationRootPath } from "@/lib/access/organization-route";
import { resolveChoirContext, ChoirContextError } from "@/lib/access/choir-context";

export async function resolveAuthenticatedDestination(rawNext: string | null | undefined) {
  if (await isAccountDeletionPending()) return ACCOUNT_DELETION_PENDING_PATH;
  const next = getSafeAuthenticationDestination(rawNext);
  if (next.accepted && next.kind === "legacy" && next.path !== "/") return next.path;
  try {
    const member = await resolveChoirContext();
    return next.accepted && next.kind === "organization"
      ? next.path
      : buildOrganizationRootPath(member.organizationId);
  } catch (error) {
    if (!(error instanceof ChoirContextError)) throw error;
    return "/";
  }
}

import "server-only";

import type { AdminRouteContext } from "@/lib/access/admin-route-context";
import { roleHasCapability } from "@/lib/access/organization-access";

export function requireValidatedAdminReadContext(
  context: Pick<AdminRouteContext, "choirContext">,
) {
  const { choirContext } = context;

  if (
    choirContext.status !== "active" ||
    !roleHasCapability(
      choirContext.role,
      "content_management",
    )
  ) {
    throw new Error("An active organization owner or admin is required.");
  }

  return choirContext.organizationId;
}

export function throwIfReadFailed(
  result: { error: unknown },
): asserts result is { error: null } {
  if (result.error) {
    throw result.error;
  }
}

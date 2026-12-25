"use server";

import { runCanonicalOwnerMutation } from "@/lib/actions/admin-mutation-context";
import {
  assertApprovedMutationFields,
  mutationFields,
  type AdminMutationFieldPolicy,
} from "@/lib/actions/admin-mutation-input";
import {
  appointOrganizationAdminAction,
  revokeOrganizationAdminAction,
  transferOrganizationOwnershipFromOwnerAction,
  updateOrganizationAdminGovernanceAction,
} from "@/lib/actions/admin";
import type { OrganizationCapability } from "@/lib/access/organization-access";

/**
 * Owner-exclusive scoped mutations.
 *
 * The organization comes from the canonical route, never from the form, and the
 * Owner role plus the requested capability are re-resolved server-side on every
 * call. An administrator replaying one of these submissions is rejected before
 * any write, even though the same underlying operation is reachable to them
 * from the member directory where the product intends it to be.
 */
function scopedOwnerFormMutation<Result>(
  operation: (formData: FormData) => Promise<Result>,
  fieldPolicy: AdminMutationFieldPolicy,
  capability: OrganizationCapability,
) {
  return async (organizationId: string, formData: FormData) => {
    assertApprovedMutationFields(formData, fieldPolicy);
    return runCanonicalOwnerMutation(
      organizationId,
      () => operation(formData),
      capability,
    );
  };
}

const membershipIdFields = mutationFields("id");

export const appointScopedOrganizationAdminAction = scopedOwnerFormMutation(
  appointOrganizationAdminAction,
  membershipIdFields,
  "role_administration",
);

export const revokeScopedOrganizationAdminAction = scopedOwnerFormMutation(
  revokeOrganizationAdminAction,
  membershipIdFields,
  "role_administration",
);

export const updateScopedOrganizationAdminGovernanceAction =
  scopedOwnerFormMutation(
    updateOrganizationAdminGovernanceAction,
    mutationFields("admins_can_manage_admins"),
    "owner_transfer",
  );

export const transferScopedOwnershipFromOwnerDashboardAction =
  scopedOwnerFormMutation(
    transferOrganizationOwnershipFromOwnerAction,
    membershipIdFields,
    "owner_transfer",
  );

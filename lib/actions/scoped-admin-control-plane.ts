"use server";

import type { OrganizationCapability } from "@/lib/access/organization-access";
import { AdminRouteContextError } from "@/lib/access/admin-route-context";
import {
  runCanonicalAdminMutation,
} from "@/lib/actions/admin-mutation-context";
import {
  assertApprovedMutationFields,
  mutationFields,
  type AdminMutationFieldPolicy,
} from "@/lib/actions/admin-mutation-input";
import {
  approveMemberAction,
  convertGuestToMemberAction,
  deactivateMemberAction,
  reactivateMemberAction,
  rejectMemberAction,
  removeMemberAction,
  transferOrganizationOwnershipAction,
  updateMemberRoleAction,
} from "@/lib/actions/admin";
import {
  cancelMemberInvitationAction,
  createGuestUserAction,
  createMemberUserAction,
  deleteMemberInvitationAction,
  inviteMemberAction,
  resendMemberInvitationAction,
} from "@/lib/actions/member-onboarding";
import type { MemberOnboardingActionState } from "@/lib/member-onboarding";
import {
  saveOrganizationLogoAction,
  saveOrganizationMetadataAction,
} from "@/lib/actions/organization-settings";
import type {
  OrganizationLogoActionState,
  OrganizationMetadataActionState,
} from "@/lib/actions/organization-settings-action-state";
import {
  archiveEnsembleAction,
  createEnsembleAction,
  reactivateEnsembleAction,
  reorderEnsembleAction,
  updateEnsembleMetadataAction,
} from "@/lib/actions/ensemble-management";
import type { EnsembleManagementActionState } from "@/lib/actions/ensemble-management-action-state";

function scopedFormMutation<Result>(
  operation: (formData: FormData) => Promise<Result>,
  fieldPolicy: AdminMutationFieldPolicy,
  capability: OrganizationCapability,
) {
  return async (organizationId: string, formData: FormData) => {
    assertApprovedMutationFields(formData, fieldPolicy);
    return runCanonicalAdminMutation(
      organizationId,
      () => operation(formData),
      capability,
    );
  };
}

function scopedStatefulFormMutation<State>(
  operation: (state: State, formData: FormData) => Promise<State>,
  fieldPolicy: AdminMutationFieldPolicy,
  capability: OrganizationCapability,
  authorizationFailureState?: State,
) {
  return async (
    organizationId: string,
    state: State,
    formData: FormData,
  ) => {
    assertApprovedMutationFields(formData, fieldPolicy);
    try {
      return await runCanonicalAdminMutation(
        organizationId,
        () => operation(state, formData),
        capability,
      );
    } catch (error) {
      if (authorizationFailureState && error instanceof AdminRouteContextError) {
        return authorizationFailureState;
      }

      throw error;
    }
  };
}

const onboardingFields = mutationFields(
  "email",
  "display_name",
  "role",
  "ensemble_assignments",
  "guest_can_view_sheet_music",
  "guest_access_expires_at",
  "setup_method",
);
const invitationFields = mutationFields("invitation_id");
const memberIdFields = mutationFields("id");
const memberRoleFields = mutationFields(
  "id",
  "role",
  "ensemble_assignments",
  "guest_can_view_sheet_music",
  "guest_access_expires_at",
);

export const inviteScopedMemberAction = scopedStatefulFormMutation<MemberOnboardingActionState>(
  inviteMemberAction,
  onboardingFields,
  "membership_administration",
);
export const createScopedMemberUserAction = scopedStatefulFormMutation<MemberOnboardingActionState>(
  createMemberUserAction,
  onboardingFields,
  "membership_administration",
);
export const createScopedGuestUserAction = scopedStatefulFormMutation<MemberOnboardingActionState>(
  createGuestUserAction,
  onboardingFields,
  "membership_administration",
);
export const resendScopedMemberInvitationAction = scopedFormMutation(
  resendMemberInvitationAction,
  invitationFields,
  "membership_administration",
);
export const cancelScopedMemberInvitationAction = scopedFormMutation(
  cancelMemberInvitationAction,
  invitationFields,
  "membership_administration",
);
export const deleteScopedMemberInvitationAction = scopedFormMutation(
  deleteMemberInvitationAction,
  invitationFields,
  "membership_administration",
);
export const approveScopedMemberAction = scopedFormMutation(
  approveMemberAction,
  mutationFields(
    "id",
    "display_name",
    "role",
    "ensemble_assignments",
    "guest_can_view_sheet_music",
    "guest_access_expires_at",
  ),
  "membership_administration",
);
export const updateScopedMemberRoleAction = scopedFormMutation(
  updateMemberRoleAction,
  memberRoleFields,
  "role_administration",
);
export const convertScopedGuestToMemberAction = scopedFormMutation(
  convertGuestToMemberAction,
  memberIdFields,
  "role_administration",
);
export const deactivateScopedMemberAction = scopedFormMutation(
  deactivateMemberAction,
  memberIdFields,
  "membership_administration",
);
export const rejectScopedMemberAction = scopedFormMutation(
  rejectMemberAction,
  mutationFields("id", "reject_reason"),
  "membership_administration",
);
export const reactivateScopedMemberAction = scopedFormMutation(
  reactivateMemberAction,
  mutationFields("id", "ensemble_assignments"),
  "membership_administration",
);
export const removeScopedMemberAction = scopedFormMutation(
  removeMemberAction,
  memberIdFields,
  "membership_administration",
);
export const transferScopedOrganizationOwnershipAction = scopedFormMutation(
  transferOrganizationOwnershipAction,
  memberIdFields,
  "owner_transfer",
);

export const saveScopedOrganizationMetadataAction =
  scopedStatefulFormMutation<OrganizationMetadataActionState>(
    saveOrganizationMetadataAction,
    mutationFields(
      "organization_name",
      "organization_short_name",
    ),
    "organization_settings_management",
    { status: "error", messageKey: "not_authorized" },
  );
export const saveScopedOrganizationLogoAction =
  scopedStatefulFormMutation<OrganizationLogoActionState>(
    saveOrganizationLogoAction,
    mutationFields("logo", "intent"),
    "organization_settings_management",
    { status: "error", messageKey: "not_authorized" },
  );

const ensembleMetadataFields = mutationFields("ensemble_id", "name", "short_name");
const ensembleIdFields = mutationFields("ensemble_id");

export const createScopedEnsembleAction =
  scopedStatefulFormMutation<EnsembleManagementActionState>(
    createEnsembleAction,
    ensembleMetadataFields,
    "content_management",
    { status: "error", messageKey: "not_authorized" },
  );
export const updateScopedEnsembleMetadataAction =
  scopedStatefulFormMutation<EnsembleManagementActionState>(
    updateEnsembleMetadataAction,
    ensembleMetadataFields,
    "content_management",
    { status: "error", messageKey: "not_authorized" },
  );
export const archiveScopedEnsembleAction =
  scopedStatefulFormMutation<EnsembleManagementActionState>(
    archiveEnsembleAction,
    ensembleIdFields,
    "content_management",
    { status: "error", messageKey: "not_authorized" },
  );
export const reactivateScopedEnsembleAction =
  scopedStatefulFormMutation<EnsembleManagementActionState>(
    reactivateEnsembleAction,
    ensembleIdFields,
    "content_management",
    { status: "error", messageKey: "not_authorized" },
  );
export const reorderScopedEnsembleAction =
  scopedStatefulFormMutation<EnsembleManagementActionState>(
    reorderEnsembleAction,
    mutationFields("ensemble_id", "status", "direction"),
    "content_management",
    { status: "error", messageKey: "not_authorized" },
  );

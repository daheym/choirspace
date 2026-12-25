"use server";

import {
  runCanonicalEnsembleAdminMutation,
} from "@/lib/actions/admin-mutation-context";
import { EnsembleRouteContextError } from "@/lib/access/ensemble-route-context";
import {
  assertApprovedMutationFields,
  mutationFields,
  type AdminMutationFieldPolicy,
} from "@/lib/actions/admin-mutation-input";
import type { EnsembleVoiceGroupActionState } from "@/lib/actions/ensemble-voice-group-action-state";
import {
  createEnsembleVoiceGroupAction,
  deleteEnsembleVoiceGroupAction,
  reorderEnsembleVoiceGroupAction,
  saveEnsembleVoiceGroupOrderAction,
  saveMyEnsembleParticipationAction,
  setEnsembleVoiceGroupActiveAction,
  updateEnsembleVoiceGroupAction,
} from "@/lib/actions/ensemble-voice-groups";

function scopedEnsembleStatefulMutation(
  operation: (
    state: EnsembleVoiceGroupActionState,
    formData: FormData,
  ) => Promise<EnsembleVoiceGroupActionState>,
  fields: AdminMutationFieldPolicy,
) {
  return async (
    organizationId: string,
    ensembleId: string,
    state: EnsembleVoiceGroupActionState,
    formData: FormData,
  ) => {
    assertApprovedMutationFields(formData, fields);
    try {
      return await runCanonicalEnsembleAdminMutation(
        organizationId,
        ensembleId,
        () => operation(state, formData),
      );
    } catch (error) {
      if (error instanceof EnsembleRouteContextError) {
        return { status: "error" as const, messageKey: "not_authorized" as const };
      }
      throw error;
    }
  };
}

export const saveMyScopedEnsembleParticipationAction =
  scopedEnsembleStatefulMutation(
    saveMyEnsembleParticipationAction,
    mutationFields("intent", "voice_group_id"),
  );
export const createScopedEnsembleVoiceGroupAction =
  scopedEnsembleStatefulMutation(
    createEnsembleVoiceGroupAction,
    mutationFields("name", "short_name"),
  );
export const updateScopedEnsembleVoiceGroupAction =
  scopedEnsembleStatefulMutation(
    updateEnsembleVoiceGroupAction,
    mutationFields("voice_group_id", "name", "short_name"),
  );
export const setScopedEnsembleVoiceGroupActiveAction =
  scopedEnsembleStatefulMutation(
    setEnsembleVoiceGroupActiveAction,
    mutationFields("voice_group_id", "active"),
  );
export const reorderScopedEnsembleVoiceGroupAction =
  scopedEnsembleStatefulMutation(
    reorderEnsembleVoiceGroupAction,
    mutationFields("voice_group_id", "direction"),
  );
export const saveScopedEnsembleVoiceGroupOrderAction =
  scopedEnsembleStatefulMutation(
    saveEnsembleVoiceGroupOrderAction,
    mutationFields("ordered_ids"),
  );
export const deleteScopedEnsembleVoiceGroupAction =
  scopedEnsembleStatefulMutation(
    deleteEnsembleVoiceGroupAction,
    mutationFields("voice_group_id"),
  );

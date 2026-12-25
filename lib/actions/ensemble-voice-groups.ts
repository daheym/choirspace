"use server";

import { roleHasCapability } from "@/lib/access/organization-access";
import { revalidatePath } from "next/cache";
import { requireEnsembleAdminMutationContext } from "@/lib/actions/admin-mutation-context";
import type { EnsembleVoiceGroupActionState } from "@/lib/actions/ensemble-voice-group-action-state";

const CONTROL_CHARACTER_PATTERN = /[\u0000-\u001f\u007f]/u;
type ValidatedNames =
  | { name: string; shortName: string | null }
  | { error: "invalid_name" | "invalid_short_name" };

export async function createEnsembleVoiceGroupAction(
  _state: EnsembleVoiceGroupActionState,
  formData: FormData,
): Promise<EnsembleVoiceGroupActionState> {
  const context = await requireEnsembleAdminMutationContext();
  const names = validateNames(formData);
  if ("error" in names) return failure(names.error);

  const { error } = await context.supabase.rpc("create_ensemble_voice_group", {
    target_ensemble_id: context.ensembleId,
    target_name: names.name,
    target_short_name: names.shortName,
  });
  if (error) return failure(mapRpcError(error.message));
  refresh(context.organizationId, context.ensembleId);
  return success("created");
}

export async function updateEnsembleVoiceGroupAction(
  _state: EnsembleVoiceGroupActionState,
  formData: FormData,
): Promise<EnsembleVoiceGroupActionState> {
  const context = await requireEnsembleAdminMutationContext();
  const voiceGroupId = String(formData.get("voice_group_id") ?? "").trim();
  const names = validateNames(formData);
  if (!voiceGroupId || "error" in names) {
    return failure("error" in names ? names.error : "conflict");
  }

  const { error } = await context.supabase.rpc("update_ensemble_voice_group", {
    target_ensemble_id: context.ensembleId,
    target_name: names.name,
    target_short_name: names.shortName,
    target_voice_group_id: voiceGroupId,
  });
  if (error) return failure(mapRpcError(error.message));
  refresh(context.organizationId, context.ensembleId);
  return success("updated");
}

export async function setEnsembleVoiceGroupActiveAction(
  _state: EnsembleVoiceGroupActionState,
  formData: FormData,
): Promise<EnsembleVoiceGroupActionState> {
  const context = await requireEnsembleAdminMutationContext();
  const voiceGroupId = String(formData.get("voice_group_id") ?? "").trim();
  const active = String(formData.get("active") ?? "") === "true";
  if (!voiceGroupId) return failure("conflict");

  const { error } = await context.supabase.rpc("set_ensemble_voice_group_active", {
    target_ensemble_id: context.ensembleId,
    target_is_active: active,
    target_voice_group_id: voiceGroupId,
  });
  if (error) return failure(mapRpcError(error.message));
  refresh(context.organizationId, context.ensembleId);
  return success(active ? "activated" : "deactivated");
}

export async function reorderEnsembleVoiceGroupAction(
  _state: EnsembleVoiceGroupActionState,
  formData: FormData,
): Promise<EnsembleVoiceGroupActionState> {
  const context = await requireEnsembleAdminMutationContext();
  const voiceGroupId = String(formData.get("voice_group_id") ?? "").trim();
  const direction = String(formData.get("direction") ?? "");
  if (!voiceGroupId || !["up", "down"].includes(direction)) {
    return failure("conflict");
  }

  const { data: rows, error: readError } = await context.supabase
    .from("voice_groups")
    .select("id")
    .eq("ensemble_id", context.ensembleId)
    .order("sort_order", { ascending: true })
    .order("name", { ascending: true })
    .order("id", { ascending: true });
  if (readError || !rows) return failure("save_failed");

  const orderedIds = rows.map((row) => row.id);
  const index = orderedIds.indexOf(voiceGroupId);
  const adjacent = direction === "up" ? index - 1 : index + 1;
  if (index < 0 || adjacent < 0 || adjacent >= orderedIds.length) {
    return failure("conflict");
  }
  [orderedIds[index], orderedIds[adjacent]] = [
    orderedIds[adjacent],
    orderedIds[index],
  ];

  const { error } = await context.supabase.rpc("reorder_ensemble_voice_groups", {
    ordered_ids: orderedIds,
    target_ensemble_id: context.ensembleId,
  });
  if (error) return failure(mapRpcError(error.message));
  refresh(context.organizationId, context.ensembleId);
  return success("reordered");
}

export async function saveEnsembleVoiceGroupOrderAction(
  _state: EnsembleVoiceGroupActionState,
  formData: FormData,
): Promise<EnsembleVoiceGroupActionState> {
  const context = await requireEnsembleAdminMutationContext();
  const orderedIds = formData
    .getAll("ordered_ids")
    .map(String)
    .map((id) => id.trim())
    .filter(Boolean);

  const { data: rows, error: readError } = await context.supabase
    .from("voice_groups")
    .select("id")
    .eq("ensemble_id", context.ensembleId);
  if (readError || !rows) return failure("save_failed");

  const persistedIds = new Set(rows.map((row) => row.id));
  if (
    orderedIds.length !== persistedIds.size ||
    new Set(orderedIds).size !== orderedIds.length ||
    orderedIds.some((id) => !persistedIds.has(id))
  ) {
    return failure("conflict");
  }

  const { error } = await context.supabase.rpc("reorder_ensemble_voice_groups", {
    ordered_ids: orderedIds,
    target_ensemble_id: context.ensembleId,
  });
  if (error) return failure(mapRpcError(error.message));
  refresh(context.organizationId, context.ensembleId);
  return success("reordered");
}

export async function deleteEnsembleVoiceGroupAction(
  _state: EnsembleVoiceGroupActionState,
  formData: FormData,
): Promise<EnsembleVoiceGroupActionState> {
  const context = await requireEnsembleAdminMutationContext();
  const voiceGroupId = String(formData.get("voice_group_id") ?? "").trim();
  if (!voiceGroupId) return failure("conflict");

  const { error } = await context.supabase.rpc("delete_ensemble_voice_group", {
    target_ensemble_id: context.ensembleId,
    target_voice_group_id: voiceGroupId,
  });
  if (error) return failure(mapRpcError(error.message));
  refresh(context.organizationId, context.ensembleId);
  return success("deleted");
}

export async function saveMyEnsembleParticipationAction(
  _state: EnsembleVoiceGroupActionState,
  formData: FormData,
): Promise<EnsembleVoiceGroupActionState> {
  const { choirContext, ensembleId, organizationId, supabase } =
    await requireEnsembleAdminMutationContext();
  if (
    !roleHasCapability(choirContext.role, "membership_administration") ||
    !roleHasCapability(choirContext.role, "voice_groups_management")
  ) {
    return failure("not_authorized");
  }

  // Resolve the target from this authenticated request. The form never takes
  // a membership ID, choir role or authority to change a different person.
  const target = {
    target_ensemble_id: ensembleId,
    target_organization_membership_id: choirContext.membershipId,
  };
  const [intent, extraIntent] = formData.getAll("intent");
  const groups = formData.getAll("voice_group_id");
  if (extraIntent !== undefined) return failure("participation_failed");
  if (intent === "leave" && groups.length === 0) {
    const { error } = await supabase.rpc(
      "remove_organization_membership_from_ensemble",
      target,
    );
    if (error) return failure("participation_failed");
  } else if (
    (intent === "join" || intent === "update") &&
    groups.length === 1 &&
    typeof groups[0] === "string"
  ) {
    const participant = { ...target, target_voice_group_id: groups[0] || null };
    const { error } = intent === "join"
      ? await supabase.rpc("assign_organization_membership_to_ensemble", participant)
      : await supabase.rpc("set_ensemble_membership_voice_group", participant);
    if (error) return failure("participation_failed");
  } else {
    return failure("participation_failed");
  }
  refresh(organizationId, ensembleId);
  revalidatePath(`/o/${organizationId}`, "layout");
  return success(intent === "leave" ? "participation_removed" : "participation_saved");
}

function validateNames(formData: FormData): ValidatedNames {
  const name = String(formData.get("name") ?? "").trim();
  const shortName = String(formData.get("short_name") ?? "").trim() || null;
  if (
    name.length < 1 ||
    name.length > 80 ||
    name.toLocaleLowerCase() === "all" ||
    CONTROL_CHARACTER_PATTERN.test(name)
  ) {
    return { error: "invalid_name" };
  }
  if (
    shortName !== null &&
    (shortName.length > 20 || CONTROL_CHARACTER_PATTERN.test(shortName))
  ) {
    return { error: "invalid_short_name" };
  }
  return { name, shortName };
}

function mapRpcError(message: string) {
  if (message.includes("voice_group_referenced") || message.includes("foreign key")) {
    return "referenced" as const;
  }
  if (message.includes("not_authorized") || message.includes("inactive")) {
    return "not_authorized" as const;
  }
  if (message.includes("not found") || message.includes("not_found")) {
    return "conflict" as const;
  }
  if (message.includes("metadata is invalid")) return "invalid_name" as const;
  return "save_failed" as const;
}

function refresh(organizationId: string, ensembleId: string) {
  revalidatePath(`/o/${organizationId}/e/${ensembleId}/settings`);
  revalidatePath(`/o/${organizationId}/admin/members`);
}

function success(
  messageKey: Extract<EnsembleVoiceGroupActionState["messageKey"],
    "created" | "updated" | "activated" | "deactivated" | "reordered" | "deleted" |
    "participation_saved" | "participation_removed">,
) {
  return { messageKey, status: "success" as const };
}

function failure(
  messageKey: Exclude<EnsembleVoiceGroupActionState["messageKey"],
    null | "created" | "updated" | "activated" | "deactivated" | "reordered" | "deleted" |
    "participation_saved" | "participation_removed">,
) {
  return { messageKey, status: "error" as const };
}

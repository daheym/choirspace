"use server";

import { revalidatePath } from "next/cache";
import { requireAdminMutationContext } from "@/lib/actions/admin-mutation-context";
import type { EnsembleManagementActionState } from "@/lib/actions/ensemble-management-action-state";

const UUID_V4_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const CONTROL_CHARACTER_PATTERN = /[\u0000-\u001f\u007f]/u;
type ValidatedNames =
  | { name: string; shortName: string | null }
  | { error: "invalid_name" | "invalid_short_name" };

export async function createEnsembleAction(
  _state: EnsembleManagementActionState,
  formData: FormData,
): Promise<EnsembleManagementActionState> {
  const { supabase, choirContext } = await requireAdminMutationContext(
    "content_management",
  );
  const ensembleId = String(formData.get("ensemble_id") ?? "").trim();
  const names = validateNames(formData);
  if (!UUID_V4_PATTERN.test(ensembleId)) return error("conflict");
  if ("error" in names) return error(names.error);

  const { data, error: rpcError } = await supabase.rpc("create_ensemble", {
    target_ensemble_id: ensembleId,
    target_name: names.name,
    target_short_name: names.shortName,
  }).maybeSingle();

  if (rpcError || data?.ensemble_id !== ensembleId) {
    return error(mapRpcError(rpcError?.message));
  }
  refresh(choirContext.organizationId);
  return success("created");
}

export async function updateEnsembleMetadataAction(
  _state: EnsembleManagementActionState,
  formData: FormData,
): Promise<EnsembleManagementActionState> {
  const { supabase, choirContext } = await requireAdminMutationContext(
    "content_management",
  );
  const ensembleId = String(formData.get("ensemble_id") ?? "").trim();
  const names = validateNames(formData);
  if (!ensembleId || "error" in names) {
    return error("error" in names ? names.error : "conflict");
  }

  const { data, error: rpcError } = await supabase
    .rpc("update_ensemble_metadata", {
      target_ensemble_id: ensembleId,
      target_name: names.name,
      target_short_name: names.shortName,
    })
    .maybeSingle();
  if (rpcError || data?.ensemble_id !== ensembleId) {
    return error(mapRpcError(rpcError?.message));
  }
  refresh(choirContext.organizationId);
  return success("updated");
}

export async function archiveEnsembleAction(
  _state: EnsembleManagementActionState,
  formData: FormData,
): Promise<EnsembleManagementActionState> {
  return changeLifecycle(formData, "archive_ensemble", "archived");
}

export async function reactivateEnsembleAction(
  _state: EnsembleManagementActionState,
  formData: FormData,
): Promise<EnsembleManagementActionState> {
  return changeLifecycle(formData, "reactivate_ensemble", "reactivated");
}

export async function reorderEnsembleAction(
  _state: EnsembleManagementActionState,
  formData: FormData,
): Promise<EnsembleManagementActionState> {
  const { supabase, choirContext } = await requireAdminMutationContext(
    "content_management",
  );
  const ensembleId = String(formData.get("ensemble_id") ?? "").trim();
  const status = String(formData.get("status") ?? "");
  const direction = String(formData.get("direction") ?? "");
  if (
    !ensembleId
    || !["active", "archived"].includes(status)
    || !["up", "down"].includes(direction)
  ) return error("conflict");

  const { data: rows, error: readError } = await supabase
    .from("ensembles")
    .select("id")
    .eq("status", status as "active" | "archived")
    .order("sort_order", { ascending: true })
    .order("name", { ascending: true })
    .order("id", { ascending: true });
  if (readError || !rows) return error("save_failed");

  const ids = rows.map((row) => row.id);
  const index = ids.indexOf(ensembleId);
  const adjacent = direction === "up" ? index - 1 : index + 1;
  if (index < 0 || adjacent < 0 || adjacent >= ids.length) {
    return error("conflict");
  }
  [ids[index], ids[adjacent]] = [ids[adjacent], ids[index]];

  const { error: rpcError } = await supabase.rpc("reorder_ensembles", {
    target_ensemble_ids: ids,
    target_status: status as "active" | "archived",
  });
  if (rpcError) return error(mapRpcError(rpcError.message));
  refresh(choirContext.organizationId);
  return success("reordered");
}

async function changeLifecycle(
  formData: FormData,
  operation: "archive_ensemble" | "reactivate_ensemble",
  messageKey: "archived" | "reactivated",
): Promise<EnsembleManagementActionState> {
  const { supabase, choirContext } = await requireAdminMutationContext(
    "content_management",
  );
  const ensembleId = String(formData.get("ensemble_id") ?? "").trim();
  if (!ensembleId) return error("conflict");

  const { data, error: rpcError } = await supabase.rpc(operation, {
    target_ensemble_id: ensembleId,
  }).maybeSingle();
  if (rpcError || data?.ensemble_id !== ensembleId) {
    return error(mapRpcError(rpcError?.message));
  }
  refresh(choirContext.organizationId);
  return success(messageKey);
}

function validateNames(formData: FormData): ValidatedNames {
  const name = String(formData.get("name") ?? "").trim();
  const shortName = String(formData.get("short_name") ?? "").trim() || null;
  if (
    name.length < 1
    || name.length > 120
    || CONTROL_CHARACTER_PATTERN.test(name)
  ) return { error: "invalid_name" as const };
  if (
    shortName !== null
    && (shortName.length > 60 || CONTROL_CHARACTER_PATTERN.test(shortName))
  ) return { error: "invalid_short_name" as const };
  return { name, shortName };
}

function mapRpcError(message = "") {
  if (message.includes("ensemble_last_active_archive_denied")) {
    return "last_active" as const;
  }
  if (message.includes("not_authorized") || message.includes("inactive")) {
    return "not_authorized" as const;
  }
  if (message.includes("conflict") || message.includes("not_found")) {
    return "conflict" as const;
  }
  if (message.includes("name_invalid")) return "invalid_name" as const;
  if (message.includes("short_name_invalid")) {
    return "invalid_short_name" as const;
  }
  return "save_failed" as const;
}

function refresh(organizationId: string) {
  revalidatePath(`/o/${organizationId}`, "layout");
  revalidatePath(`/o/${organizationId}/admin/ensembles`);
}

function success(
  messageKey: Extract<EnsembleManagementActionState["messageKey"],
    "created" | "updated" | "archived" | "reactivated" | "reordered">,
) {
  return { messageKey, status: "success" as const };
}

function error(
  messageKey: Exclude<EnsembleManagementActionState["messageKey"],
    null | "created" | "updated" | "archived" | "reactivated" | "reordered">,
) {
  return { messageKey, status: "error" as const };
}

"use server";

import { PIECE_STATUSES, isMemberPieceAvailableInEnsemble, type PieceStatus } from "@/lib/pieces";
import { revalidatePath } from "next/cache";
import { runCanonicalEnsembleAdminMutation } from "@/lib/actions/admin-mutation-context";
import { validCardReferences } from "@/lib/practice/session-card-settings";
import { parseGuidedPracticeSettings } from "@/lib/practice/session-settings";
import { loadPracticeFlowAdminCatalog } from "@/lib/practice/session-candidates";

export async function saveGuidedPracticeSettings(organizationId: string, ensembleId: string, value: unknown): Promise<"saved" | "invalid" | "failed"> {
  const settings = parseGuidedPracticeSettings(value);
  if (!settings) return "invalid";
  return runCanonicalEnsembleAdminMutation(organizationId, ensembleId, async context => {
    if (settings.version === 3) {
      const catalog = await loadPracticeFlowAdminCatalog({ ...context, memberVoiceGroupId: null });
      if (!validCardReferences(settings, catalog)) return "invalid";
    }
    if (settings.version === 2) {
      const catalog = await loadPracticeFlowAdminCatalog({ ...context, memberVoiceGroupId: null });
      if (settings.slots?.some(slot => {
        if (!slot.sourceId) return false;
        const item = catalog.find(item => item.sourceType === slot.sourceType && item.sourceId === slot.sourceId);
        return !item || (item.pieceId && settings.pieceIds !== null && !settings.pieceIds.includes(item.pieceId));
      })) return "invalid";
    }
    const requestedIds = settings.version === 3 ? [] : [...new Set([...(settings.pieceIds ?? []), ...settings.fixedPieceIds])];
    if (settings.version !== 3 && requestedIds.length) {
      const { data, error } = await context.supabase.from("pieces").select("id, status, ensemble_pieces!inner(ensemble_id, status)").eq("ensemble_pieces.ensemble_id", context.ensembleId)
        .in("ensemble_pieces.status", ["active", "archived"]).eq("is_visible", true).in("status", [...PIECE_STATUSES]).in("id", requestedIds);
      if (error) return "failed";
      if (data.length !== requestedIds.length || data.some(piece => !isMemberPieceAvailableInEnsemble(piece.status, piece.ensemble_pieces.map(link => link.status))) || settings.fixedPieceIds.some(id =>
        !settings.sourceTypes.includes("piece") || !settings.pieceStatuses.includes(data.find(piece => piece.id === id)!.status as PieceStatus) ||
        (settings.pieceIds !== null && !settings.pieceIds.includes(id)))) return "invalid";
    }
    const { error } = await context.supabase.from("guided_practice_settings").upsert({
      ensemble_id: context.ensembleId, settings,
    }, { onConflict: "ensemble_id" });
    if (error) return "failed";
    revalidatePath(`/o/${organizationId}/e/${ensembleId}/practice`, "layout");
    revalidatePath(`/o/${organizationId}/e/${ensembleId}/admin/practice/guided`);
    return "saved";
  });
}

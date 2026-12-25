import Link from "next/link";
import { notFound } from "next/navigation";
import { AdminRehearsalDetailReadPage } from "@/components/admin/AdminPlanningReads";
import { DeleteRehearsalForm, RehearsalForm } from "@/components/AdminForms";
import { T } from "@/components/T";
import { loadAdminRehearsalDetail } from "@/lib/admin/planning";
import { hasCalendarPeriodEnded } from "@/lib/calendar-period";
import {
  buildEnsembleAdminRehearsalsPath,
  buildEnsembleRehearsalsPath,
} from "@/lib/access/ensemble-route";
import type { Piece, Rehearsal, VoiceGroup } from "@/types/database";
import { getEnsembleRouteContextOrNotFound } from "../../../_route-context";

export default async function EnsembleAdminRehearsalPage({ params }: {
  params: Promise<{
    ensembleId: string;
    organizationId: string;
    rehearsalId: string;
  }>;
}) {
  const { ensembleId, organizationId, rehearsalId } = await params;
  const context = await getEnsembleRouteContextOrNotFound(
    organizationId,
    ensembleId,
    "ensemble_rehearsals_management",
  );
  const model = await loadAdminRehearsalDetail(context, rehearsalId);
  if (!model) notFound();

  const { supabase } = context.organizationContext;
  const [{ data: repertoire }, { data: voiceGroups }] = await Promise.all([
    supabase.from("ensemble_pieces").select("pieces(*)").eq("ensemble_id", context.ensembleId).eq("status", "active").order("sort_order").order("id"),
    supabase.from("voice_groups").select("*").eq("ensemble_id", context.ensembleId).order("sort_order").order("name"),
  ]);
  const rehearsal = model.rehearsal as Rehearsal & {
    rehearsal_pieces?: { note: string | null; piece_id: string | null; planned: boolean | null }[];
    rehearsal_voice_groups?: { voice_group_id: string }[];
  };
  const plannedLinks = rehearsal.rehearsal_pieces?.filter((item) => item.planned !== false) ?? [];
  const selectedPieceIds = plannedLinks.map((item) => item.piece_id).filter((id): id is string => Boolean(id));
  const selectedPieceNotes = Object.fromEntries(plannedLinks.filter((item): item is { note: string | null; piece_id: string; planned: boolean | null } => Boolean(item.piece_id)).map((item) => [item.piece_id, item.note]));
  const archiveHref = buildEnsembleAdminRehearsalsPath(context.organizationId, context.ensembleId, [rehearsal.id, "archive-notes"]);
  const wrapUpHref = buildEnsembleAdminRehearsalsPath(context.organizationId, context.ensembleId, [rehearsal.id, "wrap-up"]);
  const previewHref = `${buildEnsembleRehearsalsPath(context.organizationId, context.ensembleId, [rehearsal.id])}?from=admin-rehearsal`;

  return (
    <div className="space-y-6">
      <AdminRehearsalDetailReadPage model={model} />
      <div className="flex flex-wrap gap-2">
        <Link className="rounded-md border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-800" href={previewHref}><T id="admin.preview" /></Link>
        {!rehearsal.is_cancelled && hasCalendarPeriodEnded(rehearsal.starts_at, rehearsal.ends_at) ? (
          <Link className="rounded-md bg-teal-700 px-3 py-2 text-sm font-semibold text-white" href={wrapUpHref}>
            <T id={rehearsal.archived_at ? "rehearsalWrapUp.reopenAction" : "rehearsalWrapUp.action"} />
          </Link>
        ) : null}
        {hasCalendarPeriodEnded(rehearsal.starts_at, rehearsal.ends_at) ? (
            <Link className="rounded-md border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-800" href={archiveHref}><T id="admin.archiveNotes" /></Link>
        ) : null}
        <DeleteRehearsalForm rehearsal={rehearsal} />
      </div>
      <section className="rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-4 shadow-[var(--workspace-shadow)] sm:p-5">
        <RehearsalForm rehearsal={rehearsal} pieces={(repertoire ?? []).flatMap((item) => item.pieces ? [item.pieces as Piece] : [])} selectedPieceIds={selectedPieceIds} selectedPieceNotes={selectedPieceNotes} selectedVoiceGroupIds={(rehearsal.rehearsal_voice_groups ?? []).map((link) => link.voice_group_id)} voiceGroups={(voiceGroups ?? []) as VoiceGroup[]} />
      </section>
    </div>
  );
}

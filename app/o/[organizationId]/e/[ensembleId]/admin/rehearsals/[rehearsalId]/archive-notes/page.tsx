import Link from "next/link";
import { notFound } from "next/navigation";
import { BackLink } from "@/components/BackLink";
import { RehearsalArchiveNotesForm, RehearsalAttendanceForm } from "@/components/AdminForms";
import { T } from "@/components/T";
import { hasCalendarPeriodEnded } from "@/lib/calendar-period";
import { loadRehearsalAttendanceModel } from "@/lib/rehearsal-attendance-server";
import {
  buildEnsembleAdminRehearsalsPath,
  buildEnsembleRehearsalsPath,
} from "@/lib/access/ensemble-route";
import type { Piece, PracticeSection, Rehearsal } from "@/types/database";
import { getEnsembleRouteContextOrNotFound } from "../../../../_route-context";

type EditableRehearsal = Rehearsal & {
  rehearsal_pieces?: { piece_id: string | null; worked_on_note: string | null; actually_rehearsed: boolean | null }[];
  rehearsal_practice_sections?: { practice_section_id: string | null }[];
};
type PracticeSectionWithPiece = PracticeSection & {
  pieces: Pick<Piece, "title" | "slug" | "status"> | null;
};

export default async function EnsembleRehearsalArchiveNotesPage({ params }: {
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
  const orgId = context.organizationId;
  const { supabase } = context.organizationContext;
  const [rehearsalResult, piecesResult, sectionsResult, attendanceModel, voiceGroupsResult, privateNotesResult] = await Promise.all([
    supabase.from("rehearsals").select("*, rehearsal_pieces(piece_id, worked_on_note, actually_rehearsed), rehearsal_practice_sections:rehearsal_practice_sections!rehearsal_practice_sections_exact_rehearsal_fkey(practice_section_id)").eq("ensemble_id", context.ensembleId).eq("rehearsal_practice_sections.ensemble_id", context.ensembleId).eq("id", rehearsalId).maybeSingle(),
    // Past notes may legitimately reference repertoire that was archived after
    // the rehearsal. Keep every exact-Ensemble association available here;
    // the piece status remains visible in the form and no row is reactivated.
    supabase.from("ensemble_pieces").select("pieces(*)").eq("ensemble_id", context.ensembleId).order("sort_order").order("id"),
    supabase.from("practice_sections").select("*, pieces!inner(title, slug, status, ensemble_pieces!inner(ensemble_id))").eq("pieces.ensemble_pieces.ensemble_id", context.ensembleId).order("start_measure", { ascending: true, nullsFirst: false }).order("title").order("created_at").order("id"),
    loadRehearsalAttendanceModel(supabase, context.ensembleId, rehearsalId),
    supabase.from("voice_groups").select("*").eq("ensemble_id", context.ensembleId).order("sort_order").order("name"),
    supabase.from("rehearsal_private_notes").select("notes").eq("ensemble_id", context.ensembleId).eq("rehearsal_id", rehearsalId).maybeSingle(),
  ]);
  if (rehearsalResult.error) throw new Error(rehearsalResult.error.message);
  if (privateNotesResult.error) throw new Error(privateNotesResult.error.message);
  if (!rehearsalResult.data) notFound();

  const rehearsal = rehearsalResult.data as EditableRehearsal;
  const detailHref = buildEnsembleAdminRehearsalsPath(orgId, context.ensembleId, [rehearsal.id]);
  const previewHref = `${buildEnsembleRehearsalsPath(orgId, context.ensembleId, [rehearsal.id])}?from=admin-rehearsal`;
  const selectedPieceIds = (rehearsal.rehearsal_pieces ?? []).filter((item) => item.actually_rehearsed).map((item) => item.piece_id).filter((id): id is string => Boolean(id));
  const selectedSectionIds = (rehearsal.rehearsal_practice_sections ?? []).map((item) => item.practice_section_id).filter((id): id is string => Boolean(id));

  return (
    <div className="space-y-6">
      <BackLink href={detailHref}><T id="admin.backToRehearsalAdmin" /></BackLink>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <h1 className="text-2xl font-bold text-slate-950"><T id="admin.archiveNotes" /></h1>
        <div className="flex flex-wrap gap-2">
          <Link className="rounded-md border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-800" href={detailHref}><T id="admin.plannedInfo" /></Link>
          <Link className="rounded-md border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-800" href={previewHref}><T id="admin.preview" /></Link>
        </div>
      </div>
      {hasCalendarPeriodEnded(rehearsal.starts_at, rehearsal.ends_at) ? (
        <>
          <section className="rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-4 shadow-[var(--workspace-shadow)] sm:p-5">
            <RehearsalArchiveNotesForm privateNotes={privateNotesResult.data?.notes ?? ""} pieces={(piecesResult.data ?? []).flatMap((item) => item.pieces ? [item.pieces] : [])} practiceSections={(sectionsResult.data ?? []) as PracticeSectionWithPiece[]} rehearsal={rehearsal} rehearsalPieces={rehearsal.rehearsal_pieces ?? []} selectedActuallyRehearsedPieceIds={selectedPieceIds} selectedPracticeSectionIds={selectedSectionIds} />
          </section>
          <section className="rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-4 shadow-[var(--workspace-shadow)] sm:p-5">
            <RehearsalAttendanceForm candidates={attendanceModel.candidates} formerParticipants={attendanceModel.formerParticipants} rehearsal={rehearsal} voiceGroups={voiceGroupsResult.data ?? []} />
          </section>
        </>
      ) : (
        <p className="rounded-lg border border-dashed border-slate-300 px-4 py-5 text-sm text-slate-600"><T id="admin.archiveNotesAfterDate" /></p>
      )}
    </div>
  );
}

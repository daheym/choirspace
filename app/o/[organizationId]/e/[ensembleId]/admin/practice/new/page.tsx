import { loadPracticeTaskOptions } from "@/lib/practice/task-options";
import { BackLink } from "@/components/BackLink";
import { PracticeAssignmentForm } from "@/components/AdminForms";
import { T } from "@/components/T";
import { buildEnsembleAdminPracticePath } from "@/lib/access/ensemble-route";
import { getEnsembleRouteContextOrNotFound } from "../../../_route-context";

export default async function NewEnsemblePracticeAssignmentPage({
  params,
  searchParams,
}: {
  params: Promise<{ ensembleId: string; organizationId: string }>;
  searchParams: Promise<{ piece_id?: string }>;
}) {
  const [{ ensembleId, organizationId }, { piece_id: initialPieceId }] =
    await Promise.all([params, searchParams]);
  const context = await getEnsembleRouteContextOrNotFound(
    organizationId,
    ensembleId,
    "ensemble_rehearsals_management",
  );
  const supabase = context.organizationContext.supabase;
  const playbackOptions = await loadPracticeTaskOptions(context);
  const [pieces, practiceSections, rehearsals, voiceGroups] = await Promise.all([
    supabase
      .from("pieces")
      .select("*, ensemble_pieces!inner(ensemble_id, status)")
      .eq("ensemble_pieces.ensemble_id", context.ensembleId)
      .eq("ensemble_pieces.status", "active")
      .order("title"),
    supabase
      .from("practice_sections")
      .select("*, ensemble_practice_section_audiences!inner(ensemble_id, is_active)")
      .eq("ensemble_practice_section_audiences.ensemble_id", context.ensembleId)
      .eq("ensemble_practice_section_audiences.is_active", true)
      .eq("is_active", true)
      .not("start_measure", "is", null)
      .not("end_measure", "is", null)
      .order("title"),
    supabase
      .from("rehearsals")
      .select("*")
      .eq("ensemble_id", context.ensembleId)
      .order("starts_at"),
    supabase
      .from("voice_groups")
      .select("*")
      .eq("ensemble_id", context.ensembleId)
      .eq("is_active", true)
      .order("sort_order")
      .order("name"),
  ]);

  return (
    <div className="space-y-5">
      <BackLink
        href={buildEnsembleAdminPracticePath(
          context.organizationId,
          context.ensembleId,
        )}
      >
        <T id="admin.backToAdminPractice" />
      </BackLink>
      <h1 className="text-2xl font-bold text-slate-950">
        <T id="admin.createPracticeAssignment" />
      </h1>
      <section className="rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-4 shadow-[var(--workspace-shadow)] sm:p-5">
        <PracticeAssignmentForm
          initialPieceId={initialPieceId}
          playbackOptions={playbackOptions}
          pieces={pieces.data ?? []}
          practiceSections={practiceSections.data ?? []}
          rehearsals={rehearsals.data ?? []}
          voiceGroups={voiceGroups.data ?? []}
        />
      </section>
    </div>
  );
}

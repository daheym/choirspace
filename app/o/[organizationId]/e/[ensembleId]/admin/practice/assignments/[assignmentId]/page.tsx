import { loadPracticeTaskOptions } from "@/lib/practice/task-options";
import { notFound } from "next/navigation";
import { AdminPracticeDetailReadPage } from "@/components/admin/AdminContentReads";
import {
  DeletePracticeAssignmentForm,
  PracticeAssignmentForm,
} from "@/components/AdminForms";
import { loadAdminPracticeDetail } from "@/lib/admin/content";
import { getEnsembleRouteContextOrNotFound } from "../../../../_route-context";

export default async function EnsembleAdminPracticeAssignmentPage({ params }: {
  params: Promise<{
    assignmentId: string;
    ensembleId: string;
    organizationId: string;
  }>;
}) {
  const { assignmentId, ensembleId, organizationId } = await params;
  const context = await getEnsembleRouteContextOrNotFound(
    organizationId,
    ensembleId,
    "ensemble_rehearsals_management",
  );
  const model = await loadAdminPracticeDetail(context, assignmentId);
  if (!model) notFound();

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
      .order("sort_order")
      .order("name"),
  ]);

  return (
    <div className="space-y-5">
      <AdminPracticeDetailReadPage
        actions={<DeletePracticeAssignmentForm assignment={model.assignment} />}
        model={model}
      />
      <section className="rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-4 shadow-[var(--workspace-shadow)] sm:p-5">
        <PracticeAssignmentForm
          assignment={model.assignment}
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

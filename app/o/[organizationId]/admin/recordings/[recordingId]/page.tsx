import { notFound } from "next/navigation";
import { AdminRecordingDetailReadPage } from "@/components/admin/AdminContentReads";
import { loadAdminRecordingDetail } from "@/lib/admin/content";
import { getAdminRouteContextOrNotFound } from "../../_route-context";
import { DeleteRecordingForm } from "@/components/EventAdminForms";
import { RecordingForm } from "@/components/RecordingForm";

export default async function AdminRecordingPage({
  params,
}: {
  params: Promise<{ organizationId: string; recordingId: string }>;
}) {
  const { organizationId, recordingId } = await params;
  const context = await getAdminRouteContextOrNotFound(organizationId);
  const model = await loadAdminRecordingDetail(context, recordingId);

  if (!model) {
    notFound();
  }

  const [projects, pieces] = await Promise.all([
    context.supabase.from("projects").select("*, project_ensembles(ensembles(name, status))").order("title"),
    context.supabase.from("pieces").select("*").order("title"),
  ]);

  return (
    <div className="space-y-5">
      <AdminRecordingDetailReadPage
        actions={<DeleteRecordingForm recording={model.recording} />}
        model={model}
      />
      <section className="rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-4 shadow-[var(--workspace-shadow)] sm:p-5">
        <RecordingForm
          pieces={pieces.data ?? []}
          projects={projects.data ?? []}
          recording={model.recording}
        />
      </section>
    </div>
  );
}

import { BackLink } from "@/components/BackLink";
import { RecordingForm } from "@/components/RecordingForm";
import { T } from "@/components/T";
import { buildOrganizationScopedPath } from "@/lib/access/organization-route";
import { getAdminRouteContextOrNotFound } from "../../_route-context";

export default async function NewScopedRecordingPage({ params, searchParams }: {
  params: Promise<{ organizationId: string }>;
  searchParams: Promise<{ project_id?: string }>;
}) {
  const [{ organizationId }, { project_id: initialProjectId }] = await Promise.all([params, searchParams]);
  const context = await getAdminRouteContextOrNotFound(organizationId);
  const [projects, pieces] = await Promise.all([
    context.supabase.from("projects").select("*, project_ensembles(ensembles(name, status))").order("title"),
    context.supabase.from("pieces").select("*").order("title"),
  ]);
  return (
    <div className="space-y-5">
      <BackLink href={buildOrganizationScopedPath(context.organizationId, ["admin", "recordings"])}><T id="admin.backToAdminRecordings" /></BackLink>
      <h1 className="text-2xl font-bold text-slate-950"><T id="admin.addRecording" /></h1>
      <section className="rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-4 shadow-[var(--workspace-shadow)] sm:p-5"><RecordingForm initialProjectId={initialProjectId} pieces={pieces.data ?? []} projects={projects.data ?? []} /></section>
    </div>
  );
}

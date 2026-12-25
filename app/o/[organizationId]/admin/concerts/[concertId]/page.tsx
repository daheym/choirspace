import { notFound } from "next/navigation";
import { AdminConcertDetailReadPage } from "@/components/admin/AdminPlanningReads";
import Link from "next/link";
import { AdminConcertPublicationForm } from "@/components/AdminConcertPublicationForm";
import { DeleteProjectForm, ProjectForm } from "@/components/EventAdminForms";
import { T } from "@/components/T";
import { buildOrganizationScopedPath } from "@/lib/access/organization-route";
import { loadAdminConcertDetail } from "@/lib/admin/planning";
import { getAdminRouteContextOrNotFound } from "../../_route-context";
import { draftFromProgramItem } from "@/lib/concerts/program";

export default async function AdminConcertPage({
  params,
}: {
  params: Promise<{ concertId: string; organizationId: string }>;
}) {
  const { concertId, organizationId } = await params;
  const context = await getAdminRouteContextOrNotFound(organizationId);
  const model = await loadAdminConcertDetail(context, concertId);

  if (!model) {
    notFound();
  }

  const [{ data: pieces }, { data: ensembles }, { data: ensembleLinks }] = await Promise.all([
    context.supabase.from("pieces").select("*").order("title"),
    context.supabase.from("ensembles").select("*").eq("status", "active").order("sort_order").order("name"),
    context.supabase.from("project_ensembles").select("ensemble_id").eq("project_id", model.concert.id),
  ]);
  const recordingHref = `${buildOrganizationScopedPath(context.organizationId, ["admin", "recordings", "new"])}?project_id=${encodeURIComponent(model.concert.id)}`;

  return (
    <div className="space-y-5">
      <AdminConcertDetailReadPage
        actions={<DeleteProjectForm project={model.concert} />}
        model={model}
      />
      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
        <AdminConcertPublicationForm
          audience={(ensembles ?? []).filter(ensemble =>
            ensembleLinks?.some(link => link.ensemble_id === ensemble.id),
          ).map(ensemble => ensemble.name).join(", ")}
          isPublished={model.concert.is_published}
          projectId={model.concert.id}
        />
        <div className="flex flex-wrap gap-2">
          <Link
            className="inline-flex min-h-11 items-center rounded-md bg-teal-700 px-3 py-2 text-sm font-semibold text-white hover:bg-teal-800"
            href={recordingHref}
          >
            <span aria-hidden="true" className="mr-1 text-base leading-none">
              +
            </span>
            <T id="admin.addRecording" />
          </Link>
        </div>
      </div>
      <section className="rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-4 shadow-[var(--workspace-shadow)] sm:p-5">
        <ProjectForm
          ensembles={ensembles ?? []}
          pieces={pieces ?? []}
          project={model.concert}
          program={model.program.map(draftFromProgramItem)}
          selectedEnsembleIds={(ensembleLinks ?? []).map((link) => link.ensemble_id)}
        />
      </section>
    </div>
  );
}

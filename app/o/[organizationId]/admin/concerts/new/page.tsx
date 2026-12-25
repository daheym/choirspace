import { BackLink } from "@/components/BackLink";
import { ProjectForm } from "@/components/EventAdminForms";
import { T } from "@/components/T";
import { buildOrganizationScopedPath } from "@/lib/access/organization-route";
import { getAdminRouteContextOrNotFound } from "../../_route-context";

export default async function NewScopedConcertPage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  const context = await getAdminRouteContextOrNotFound(organizationId);
  const [{ data: pieces }, { data: ensembles }] = await Promise.all([
    context.supabase.from("pieces").select("*").order("title"),
    context.supabase.from("ensembles").select("*").eq("status", "active").order("sort_order").order("name"),
  ]);
  const selectedEnsembleIds = ensembles?.length === 1 ? [ensembles[0].id] : [];

  return (
    <div className="space-y-5">
      <BackLink href={buildOrganizationScopedPath(context.organizationId, ["admin", "concerts"])}><T id="admin.backToAdminConcerts" /></BackLink>
      <h1 className="text-2xl font-bold text-slate-950"><T id="admin.createConcert" /></h1>
      <section className="rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-4 shadow-[var(--workspace-shadow)] sm:p-5">
        <ProjectForm
          ensembles={ensembles ?? []}
          pieces={pieces ?? []}
          selectedEnsembleIds={selectedEnsembleIds}
        />
      </section>
    </div>
  );
}

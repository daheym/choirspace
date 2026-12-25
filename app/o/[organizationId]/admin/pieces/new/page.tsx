import { BackLink } from "@/components/BackLink";
import { PieceForm } from "@/components/AdminForms";
import { T } from "@/components/T";
import { buildOrganizationScopedPath } from "@/lib/access/organization-route";
import { getAdminRouteContextOrNotFound } from "../../_route-context";

export default async function NewScopedPiecePage({
  params,
}: {
  params: Promise<{ organizationId: string }>;
}) {
  const { organizationId } = await params;
  const context = await getAdminRouteContextOrNotFound(organizationId);
  const [{ data: projects }, { data: ensembles }] = await Promise.all([
    context.supabase
      .from("projects")
      .select("*")
      .order("starts_at", { ascending: false, nullsFirst: false })
      .order("title", { ascending: true }),
    context.supabase
      .from("ensembles")
      .select("*")
      .eq("status", "active")
      .order("sort_order")
      .order("name"),
  ]);
  const selectedEnsembleIds = ensembles?.length === 1 ? [ensembles[0].id] : [];

  return (
    <div className="space-y-5">
      <BackLink href={buildOrganizationScopedPath(context.organizationId, ["admin", "pieces"])}>
        <T id="admin.backToAdminPieces" />
      </BackLink>
      <h1 className="text-2xl font-bold text-slate-950"><T id="admin.createPiece" /></h1>
      <section className="rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-4 shadow-[var(--workspace-shadow)] sm:p-5">
        <PieceForm
          ensembles={ensembles ?? []}
          projects={projects ?? []}
          selectedEnsembleIds={selectedEnsembleIds}
        />
      </section>
    </div>
  );
}

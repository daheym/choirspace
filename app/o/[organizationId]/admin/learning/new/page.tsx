import { BackLink } from "@/components/BackLink";
import { LearningResourceForm } from "@/components/AdminForms";
import { T } from "@/components/T";
import { buildOrganizationScopedPath } from "@/lib/access/organization-route";
import { getAdminRouteContextOrNotFound } from "../../_route-context";

export default async function NewScopedLearningResourcePage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  const context = await getAdminRouteContextOrNotFound(organizationId);
  return (
    <div className="space-y-5">
      <BackLink href={buildOrganizationScopedPath(context.organizationId, ["admin", "learning"])}><T id="admin.backToAdminLearning" /></BackLink>
      <header><h1 className="text-2xl font-bold text-slate-950"><T id="admin.createLearningResource" /></h1><p className="mt-1 text-sm text-slate-600"><T id="admin.createLearningResourceDescription" /></p></header>
      <section className="rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-4 shadow-[var(--workspace-shadow)] sm:p-5"><LearningResourceForm /></section>
    </div>
  );
}

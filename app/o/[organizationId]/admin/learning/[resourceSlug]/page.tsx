import { notFound } from "next/navigation";
import { AdminLearningDetailReadPage } from "@/components/admin/AdminContentReads";
import { loadAdminLearningResourceDetail } from "@/lib/learning/read-model";
import { getAdminRouteContextOrNotFound } from "../../_route-context";
import { DeleteLearningResourceForm, LearningResourceForm } from "@/components/AdminForms";

export default async function AdminLearningResourcePage({
  params,
}: {
  params: Promise<{ organizationId: string; resourceSlug: string }>;
}) {
  const { organizationId, resourceSlug } = await params;
  const context = await getAdminRouteContextOrNotFound(organizationId);
  const detail = await loadAdminLearningResourceDetail(context, resourceSlug);

  if (!detail) {
    notFound();
  }

  return (
    <div className="space-y-5">
      <AdminLearningDetailReadPage
        actions={<DeleteLearningResourceForm resource={detail.resource} />}
        detail={detail}
        organizationId={context.organizationId}
      />
      <section className="rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-4 shadow-[var(--workspace-shadow)] sm:p-5">
        <LearningResourceForm resource={detail.resource} />
      </section>
    </div>
  );
}

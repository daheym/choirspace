import { BackLink } from "@/components/BackLink";
import { RehearsalForm } from "@/components/AdminForms";
import { T } from "@/components/T";
import { buildEnsembleAdminRehearsalsPath } from "@/lib/access/ensemble-route";
import { getEnsembleRouteContextOrNotFound } from "../../../_route-context";

export default async function NewEnsembleRehearsalPage({ params }: {
  params: Promise<{ ensembleId: string; organizationId: string }>;
}) {
  const { ensembleId, organizationId } = await params;
  const context = await getEnsembleRouteContextOrNotFound(
    organizationId,
    ensembleId,
    "ensemble_rehearsals_management",
  );
  const { supabase } = context.organizationContext;
  const [{ data: repertoire }, { data: voiceGroups }] = await Promise.all([
    supabase.from("ensemble_pieces").select("pieces(*)").eq("ensemble_id", context.ensembleId).eq("status", "active").order("sort_order").order("id"),
    supabase.from("voice_groups").select("*").eq("ensemble_id", context.ensembleId).eq("is_active", true).order("sort_order").order("name"),
  ]);

  return (
    <div className="space-y-5">
      <BackLink href={buildEnsembleAdminRehearsalsPath(context.organizationId, context.ensembleId)}><T id="admin.backToAdminRehearsals" /></BackLink>
      <h1 className="text-2xl font-bold text-slate-950"><T id="admin.newRehearsal" /></h1>
      <section className="rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-4 shadow-[var(--workspace-shadow)] sm:p-5">
        <RehearsalForm pieces={(repertoire ?? []).flatMap((item) => item.pieces ? [item.pieces] : [])} voiceGroups={voiceGroups ?? []} />
      </section>
    </div>
  );
}

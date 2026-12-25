import { BackLink } from "@/components/BackLink";
import { RehearsalBatchForm } from "@/components/BatchCalendarEventForm";
import { T } from "@/components/T";
import { buildEnsembleAdminRehearsalsPath } from "@/lib/access/ensemble-route";
import type { VoiceGroup } from "@/types/database";
import { getEnsembleRouteContextOrNotFound } from "../../../_route-context";

export default async function EnsembleRehearsalBatchPage({ params }: {
  params: Promise<{ ensembleId: string; organizationId: string }>;
}) {
  const { ensembleId, organizationId } = await params;
  const context = await getEnsembleRouteContextOrNotFound(
    organizationId,
    ensembleId,
    "ensemble_rehearsals_management",
  );
  const { data: voiceGroups } = await context.organizationContext.supabase
    .from("voice_groups")
    .select("*")
    .eq("ensemble_id", context.ensembleId)
    .eq("is_active", true)
    .order("sort_order")
    .order("name");

  return (
    <div className="space-y-5">
      <BackLink href={buildEnsembleAdminRehearsalsPath(context.organizationId, context.ensembleId)}><T id="admin.backToAdminRehearsals" /></BackLink>
      <div><h1 className="text-2xl font-bold text-slate-950"><T id="admin.createSeveralDates" /></h1><p className="mt-2 text-slate-600"><T id="admin.batchCalendarDescription" /></p></div>
      <section className="rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-4 shadow-[var(--workspace-shadow)] sm:p-5">
        <RehearsalBatchForm voiceGroups={(voiceGroups ?? []) as VoiceGroup[]} />
      </section>
    </div>
  );
}

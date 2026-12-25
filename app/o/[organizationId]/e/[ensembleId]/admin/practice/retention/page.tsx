import { getTranslations } from "next-intl/server";
import { BackLink } from "@/components/BackLink";
import { loadAssignmentRetentionPolicy, loadAssignmentRetentionPreview } from "@/lib/practice/assignment-retention-store";
import { buildEnsembleAdminPracticePath } from "@/lib/access/ensemble-route";
import { getEnsembleRouteContextOrNotFound } from "../../../_route-context";
import { saveAssignmentRetentionPolicy } from "./actions";

export default async function AssignmentRetentionPage({ params, searchParams }: {
  params: Promise<{ organizationId: string; ensembleId: string }>;
  searchParams: Promise<{ result?: string }>;
}) {
  const { organizationId, ensembleId } = await params;
  const route = await getEnsembleRouteContextOrNotFound(organizationId, ensembleId, "ensemble_rehearsals_management");
  const context = { ...route.organizationContext, ensembleId: route.ensembleId };
  const [policy, t, query] = await Promise.all([
    loadAssignmentRetentionPolicy(context), getTranslations("admin.assignmentRetention"), searchParams,
  ]);
  const preview = await loadAssignmentRetentionPreview(context, policy);
  const fields = ["member_visible_days", "completed_visible_days", "guided_practice_days"] as const;
  return <div className="space-y-6">
    <BackLink href={buildEnsembleAdminPracticePath(route.organizationId, route.ensembleId)}>{t("back")}</BackLink>
    <header>
      <h1 className="text-2xl font-bold text-[var(--workspace-text)]">{t("title")}</h1>
      <p className="mt-2 max-w-3xl text-[var(--workspace-text-muted)]">{t("description")}</p>
    </header>
    {query.result === "saved" ? <p role="status" className="rounded-lg border border-teal-200 bg-teal-50 p-4 text-teal-950">{t("saved")}</p> : null}
    {query.result === "invalid" || query.result === "invalidCleanup" || query.result === "failed" ? <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-950">{t(query.result)}</p> : null}
    <section className="rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-4 shadow-[var(--workspace-shadow)] sm:p-5">
      <h2 className="text-lg font-semibold">{t("policyTitle")}</h2>
      <p className="mt-1 text-sm text-[var(--workspace-text-muted)]">{t("policyHelp")}</p>
      <form action={saveAssignmentRetentionPolicy.bind(null, route.organizationId, route.ensembleId)} className="mt-5 space-y-5">
        <div className="grid gap-5 lg:grid-cols-3">
          {fields.map(field => <label key={field} className="block">
            <span id={`${field}-label`} className="text-sm font-semibold">{t(field)}</span>
            <input aria-labelledby={`${field}-label`} aria-describedby={`${field}-help`} className="mt-2 min-h-12 w-full rounded-lg border border-slate-300 bg-white px-4 text-base text-slate-950 outline-none focus:border-teal-700"
              name={field} type="number" inputMode="numeric" min={0} max={3650} step={1} required defaultValue={policy[field]} />
            <span id={`${field}-help`} className="mt-2 block text-sm text-[var(--workspace-text-muted)]">{t(`${field}_help`)}</span>
          </label>)}
        </div>
        <p className="text-sm text-[var(--workspace-text-muted)]">{t("limits")}</p>
        <fieldset className="space-y-4 rounded-lg border border-red-200 p-4">
          <legend className="px-1 font-semibold text-red-900">{t("cleanupTitle")}</legend>
          <p className="text-sm text-[var(--workspace-text-muted)]">{t("cleanupHelp")}</p>
          <label className="block">
            <span id="delete-after-label" className="text-sm font-semibold">{t("deleteAfterDays")}</span>
            <input aria-labelledby="delete-after-label" aria-describedby="delete-after-help" className="mt-2 min-h-12 w-full rounded-lg border border-slate-300 bg-white px-4 text-base text-slate-950 sm:max-w-xs"
              name="delete_after_days" type="number" inputMode="numeric" min={1} max={3650} step={1} defaultValue={policy.delete_after_days ?? 365} />
            <span id="delete-after-help" className="mt-2 block text-sm text-[var(--workspace-text-muted)]">{t("deleteAfterHelp")}</span>
          </label>
          <label className="flex items-start gap-3 rounded-lg bg-red-50 p-4 text-sm font-semibold text-red-950">
            <input className="mt-0.5 size-5 shrink-0 accent-red-700" name="confirm_auto_delete" type="checkbox" defaultChecked={policy.delete_after_days !== null} />
            <span>{t("confirmAutoDelete")}</span>
          </label>
        </fieldset>
        <button className="min-h-12 rounded-lg bg-teal-700 px-5 py-3 font-semibold text-white hover:bg-teal-800">{t("save")}</button>
      </form>
    </section>
    <section className="rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface-muted)] p-4 sm:p-5">
      <h2 className="text-lg font-semibold">{t("previewTitle")}</h2>
      <p className="mt-1 text-sm text-[var(--workspace-text-muted)]">{t("previewHelp")}</p>
      <dl className="mt-4 grid gap-3 sm:grid-cols-2">
        {(["member_visible_days", "guided_practice_days"] as const).map(field => <div key={field} className="rounded-lg border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-4">
          <dt className="text-sm text-[var(--workspace-text-muted)]">{t(`${field}_count`)}</dt>
          <dd className="mt-1 text-2xl font-bold">{preview[field]}</dd>
        </div>)}
      </dl>
      <p className="mt-4 text-sm font-semibold">{preview.deletion === null ? t("cleanupDisabled") : t("cleanupCount", {
        count: preview.deletion,
      })}</p>
    </section>
    <p className="max-w-3xl text-sm text-[var(--workspace-text-muted)]">{t("historyHelp")}</p>
  </div>;
}

import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { AdminHeaderActions, AdminHeaderOverflowMenu } from "@/components/AdminHeaderActions";
import { AdminCreateLink } from "./AdminCreateLink";
import { buildEnsembleAdminPracticePath } from "@/lib/access/ensemble-route";

export async function PracticeAdminActions({ organizationId, ensembleId }: { organizationId: string; ensembleId: string }) {
  const t = await getTranslations("admin");
  const guided = await getTranslations("guidedPractice.settings");
  const path = (segment: string) => buildEnsembleAdminPracticePath(organizationId, ensembleId, [segment]);
  return <AdminHeaderActions>
    <Link className="col-span-2 inline-flex min-h-11 items-center rounded-lg border border-slate-300 px-3 text-sm font-semibold lg:order-1" href={path("guided")}>{guided("title")}</Link>
    <AdminCreateLink href={path("new")} />
    <AdminHeaderOverflowMenu ariaLabel={t("more")}>
      <Link className="block whitespace-nowrap rounded-md px-3 py-2.5 text-sm font-semibold text-[var(--workspace-text)] hover:bg-[var(--workspace-surface-muted)]" href={path("retention")}>{t("assignmentRetention.policyTitle")}</Link>
    </AdminHeaderOverflowMenu>
  </AdminHeaderActions>;
}

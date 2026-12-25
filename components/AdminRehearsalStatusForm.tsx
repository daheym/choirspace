"use client";

import { useTranslations } from "next-intl";
import { T } from "@/components/T";
import { updateScopedRehearsalStatusAction } from "@/lib/actions/scoped-admin-mutations";
import { useScopedEnsembleAdminAction } from "@/components/admin/ScopedAdminMutationProvider";

export function AdminRehearsalStatusForm({
  isCancelled,
  rehearsalId,
}: {
  isCancelled: boolean;
  rehearsalId: string;
}) {
  const adminT = useTranslations("admin");
  const calendarT = useTranslations("calendar");
  const action = useScopedEnsembleAdminAction(
    updateScopedRehearsalStatusAction,
  );

  return (
    <form action={action}>
      <input type="hidden" name="id" value={rehearsalId} />
      <label className="block">
        <span className="text-sm font-semibold text-[var(--workspace-text)]">
          <T id="admin.changeStatus" />
        </span>
        <select
          className="mt-2 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none focus:border-slate-500"
          defaultValue={isCancelled ? "cancelled" : "scheduled"}
          name="status"
          onChange={(event) => event.currentTarget.form?.requestSubmit()}
        >
          <option value="scheduled">{adminT("scheduled")}</option>
          <option value="cancelled">{calendarT("cancelled")}</option>
        </select>
      </label>
    </form>
  );
}

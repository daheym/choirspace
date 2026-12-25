"use client";

import { useTranslations } from "next-intl";
import { T } from "@/components/T";
import { updateScopedPracticeAssignmentStatusAction } from "@/lib/actions/scoped-admin-mutations";
import { useScopedEnsembleAdminAction } from "@/components/admin/ScopedAdminMutationProvider";

export function AdminPracticeAssignmentStatusForm({
  assignmentId,
  isActive,
}: {
  assignmentId: string;
  isActive: boolean;
}) {
  const adminT = useTranslations("admin");
  const action = useScopedEnsembleAdminAction(
    updateScopedPracticeAssignmentStatusAction,
  );

  return (
    <form action={action}>
      <input type="hidden" name="id" value={assignmentId} />
      <label className="block">
        <span className="text-sm font-semibold text-[var(--workspace-text)]">
          <T id="admin.changeStatus" />
        </span>
        <select
          className="mt-2 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none focus:border-slate-500"
          defaultValue={isActive ? "active" : "inactive"}
          name="status"
          onChange={(event) => event.currentTarget.form?.requestSubmit()}
        >
          <option value="active">{adminT("active")}</option>
          <option value="inactive">{adminT("inactive")}</option>
        </select>
      </label>
    </form>
  );
}

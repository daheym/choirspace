"use client";

import { useTranslations } from "next-intl";
import { T } from "@/components/T";
import { updateScopedLearningResourceVisibilityAction } from "@/lib/actions/scoped-admin-mutations";
import { useScopedAdminOrganizationId } from "@/components/admin/ScopedAdminMutationProvider";

export function AdminLearningResourceVisibilityForm({
  isVisible,
  resourceId,
}: {
  isVisible: boolean;
  resourceId: string;
}) {
  const commonT = useTranslations("common");
  const organizationId = useScopedAdminOrganizationId();
  const action = updateScopedLearningResourceVisibilityAction.bind(
    null,
    organizationId,
  );

  return (
    <form action={action}>
      <input type="hidden" name="id" value={resourceId} />
      <label className="block">
        <span className="text-sm font-semibold text-[var(--workspace-text)]">
          <T id="admin.changeVisibility" />
        </span>
        <select
          className="mt-2 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none focus:border-slate-500"
          defaultValue={isVisible ? "visible" : "hidden"}
          name="visibility"
          onChange={(event) => event.currentTarget.form?.requestSubmit()}
        >
          <option value="visible">{commonT("visible")}</option>
          <option value="hidden">{commonT("hidden")}</option>
        </select>
      </label>
    </form>
  );
}

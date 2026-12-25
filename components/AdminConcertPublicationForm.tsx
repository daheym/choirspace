"use client";

import { useTranslations } from "next-intl";
import { T } from "@/components/T";
import { updateScopedProjectPublicationAction } from "@/lib/actions/scoped-admin-mutations";
import { useScopedAdminOrganizationId } from "@/components/admin/ScopedAdminMutationProvider";

export function AdminConcertPublicationForm({
  audience,
  isPublished,
  projectId,
}: {
  audience: string;
  isPublished: boolean;
  projectId: string;
}) {
  const adminT = useTranslations("admin");
  const organizationId = useScopedAdminOrganizationId();
  const action = updateScopedProjectPublicationAction.bind(
    null,
    organizationId,
  );

  return (
    <form action={action}>
      <input type="hidden" name="id" value={projectId} />
      <label className="block">
        <span className="text-sm font-semibold text-[var(--workspace-text)]">
          <T id="admin.changeVisibility" />
        </span>
        <select
          className="mt-2 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none focus:border-slate-500"
          defaultValue={isPublished ? "published" : "unpublished"}
          name="publication"
          onChange={(event) => event.currentTarget.form?.requestSubmit()}
        >
          <option value="published">{adminT("published")}</option>
          <option value="unpublished">{adminT("unpublished")}</option>
        </select>
      </label>
      <p className="mt-2 break-words text-xs text-[var(--workspace-text-muted)]">
        {audience ? adminT("concertAudience", { names: audience }) : adminT("noConcertAudience")}
      </p>
    </form>
  );
}

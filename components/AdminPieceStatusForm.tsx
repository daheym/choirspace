"use client";

import { T } from "@/components/T";
import { updateScopedPieceStatusAction } from "@/lib/actions/scoped-admin-mutations";
import { useScopedAdminOrganizationId } from "@/components/admin/ScopedAdminMutationProvider";
import { statusLabel } from "@/lib/format";
import { PIECE_STATUSES } from "@/lib/pieces";
import { useTranslations } from "next-intl";

export function AdminPieceStatusForm({
  pieceId,
  status,
}: {
  pieceId: string;
  status?: string | null;
}) {
  const statusT = useTranslations("pieces.status");
  const organizationId = useScopedAdminOrganizationId();
  const action = updateScopedPieceStatusAction.bind(null, organizationId);

  return (
    <form action={action}>
      <input type="hidden" name="id" value={pieceId} />
      <label className="block">
        <span className="text-sm font-semibold text-[var(--workspace-text)]">
          <T id="admin.changeStatus" />
        </span>
        <select
          className="mt-2 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none focus:border-slate-500"
          name="status"
          defaultValue={status ?? "in_progress"}
          onChange={(event) => event.currentTarget.form?.requestSubmit()}
        >
          {PIECE_STATUSES.map((pieceStatus) => (
            <option key={pieceStatus} value={pieceStatus}>
              {statusLabel(pieceStatus, statusT)}
            </option>
          ))}
        </select>
      </label>
      <p className="mt-2 text-xs text-[var(--workspace-text-muted)]"><T id="admin.statusImpact" /></p>
    </form>
  );
}

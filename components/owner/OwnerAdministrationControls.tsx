"use client";

import { useState } from "react";
import { useFormStatus } from "react-dom";
import { useTranslations } from "next-intl";
import { ConfirmSubmitButton } from "@/components/ConfirmSubmitButton";
import { useScopedAdminAction } from "@/components/admin/ScopedAdminMutationProvider";
import {
  appointScopedOrganizationAdminAction,
  revokeScopedOrganizationAdminAction,
  transferScopedOwnershipFromOwnerDashboardAction,
  updateScopedOrganizationAdminGovernanceAction,
} from "@/lib/actions/scoped-owner-control-plane";
import type { OwnerAdministrationPerson } from "@/lib/owner/administration";

export function OwnerAdminGovernanceForm({
  adminsCanManageAdmins,
}: {
  adminsCanManageAdmins: boolean;
}) {
  const t = useTranslations("owner.members");
  const updateGovernance = useScopedAdminAction(
    updateScopedOrganizationAdminGovernanceAction,
  );
  const [enabled, setEnabled] = useState(adminsCanManageAdmins);

  return (
    <form action={updateGovernance} className="space-y-4">
      <label className="flex items-start gap-3">
        <input
          checked={enabled}
          className="mt-1 size-4"
          name="admins_can_manage_admins"
          onChange={(event) => setEnabled(event.target.checked)}
          type="checkbox"
        />
        <span>
          <span className="block text-sm font-semibold text-[var(--workspace-text)]">
            {t("adminGovernanceLabel")}
          </span>
          <span className="mt-1 block text-sm text-[var(--workspace-text-muted)]">
            {t("adminGovernanceDescription")}
          </span>
        </span>
      </label>
      <PendingButton label={t("saveAdminGovernance")} />
    </form>
  );
}

export function OwnerAppointAdminForm({
  candidates,
}: {
  candidates: readonly OwnerAdministrationPerson[];
}) {
  const t = useTranslations("owner.members");
  const appoint = useScopedAdminAction(appointScopedOrganizationAdminAction);

  if (candidates.length === 0) {
    return (
      <p className="text-sm text-[var(--workspace-text-muted)]">
        {t("noAppointableMembers")}
      </p>
    );
  }

  return (
    <form
      action={appoint}
      className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end"
    >
      <label className="grid gap-1 text-sm font-semibold">
        <span>{t("appointAdminLabel")}</span>
        <select className={inputClass} name="id" required>
          {candidates.map((candidate) => (
            <option key={candidate.id} value={candidate.id}>
              {candidate.displayName || candidate.userId}
            </option>
          ))}
        </select>
      </label>
      <PendingButton label={t("appointAdmin")} />
    </form>
  );
}

export function OwnerAdminRowControls({
  admin,
  transferable,
}: {
  admin: OwnerAdministrationPerson;
  transferable: boolean;
}) {
  const t = useTranslations("owner.members");
  const revoke = useScopedAdminAction(revokeScopedOrganizationAdminAction);
  const transfer = useScopedAdminAction(
    transferScopedOwnershipFromOwnerDashboardAction,
  );

  return (
    <div className="flex flex-wrap gap-2">
      <form action={revoke}>
        <input name="id" type="hidden" value={admin.id} />
        <ConfirmSubmitButton
          className={dangerButtonClass}
          message={t("confirmRevokeAdmin")}
        >
          {t("revokeAdmin")}
        </ConfirmSubmitButton>
      </form>
      {transferable ? (
        <form action={transfer}>
          <input name="id" type="hidden" value={admin.id} />
          <ConfirmSubmitButton
            className={dangerButtonClass}
            message={t("confirmTransferOwnership")}
          >
            {t("transferOwnership")}
          </ConfirmSubmitButton>
        </form>
      ) : null}
    </div>
  );
}

function PendingButton({ label }: { label: string }) {
  const { pending } = useFormStatus();
  const t = useTranslations("admin.memberOnboarding");

  return (
    <button
      aria-disabled={pending}
      className={primaryButtonClass}
      disabled={pending}
      type="submit"
    >
      {pending ? t("submitting") : label}
    </button>
  );
}

const inputClass =
  "min-h-10 rounded-lg border border-[var(--workspace-border-strong)] bg-[var(--workspace-surface)] px-3 text-sm";
const primaryButtonClass =
  "inline-flex min-h-10 items-center justify-center rounded-lg bg-[var(--workspace-accent)] px-4 py-2 text-sm font-semibold text-[var(--workspace-on-accent)] disabled:opacity-60";
const dangerButtonClass =
  "min-h-10 rounded-lg border border-red-300 bg-white px-4 py-2 text-sm font-semibold text-red-700 disabled:opacity-60";

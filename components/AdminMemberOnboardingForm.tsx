"use client";

import { useActionState, useState } from "react";
import { useTranslations } from "next-intl";
import {
  createScopedGuestUserAction,
  createScopedMemberUserAction,
  inviteScopedMemberAction,
} from "@/lib/actions/scoped-admin-control-plane";
import { useScopedAdminAction } from "@/components/admin/ScopedAdminMutationProvider";
import { EnsembleAssignmentFields } from "@/components/admin/EnsembleAssignmentFields";
import {
  initialMemberOnboardingActionState,
  type AdminOnboardingMode,
  type OnboardingEnsembleOption,
} from "@/lib/member-onboarding";
import type { UserRole } from "@/types/database";

const roles: UserRole[] = ["member", "guest", "admin"];

export function AdminMemberOnboardingForm({
  canManageAdminRole,
  ensembles,
  mode,
}: {
  canManageAdminRole: boolean;
  ensembles: readonly OnboardingEnsembleOption[];
  mode: AdminOnboardingMode;
}) {
  const t = useTranslations("admin.memberOnboarding");
  const scopedInviteAction = useScopedAdminAction(
    inviteScopedMemberAction,
  );
  const scopedCreateMemberAction = useScopedAdminAction(
    createScopedMemberUserAction,
  );
  const scopedCreateGuestAction = useScopedAdminAction(
    createScopedGuestUserAction,
  );
  const action =
    mode === "invite"
      ? scopedInviteAction
      : mode === "create_guest"
        ? scopedCreateGuestAction
        : scopedCreateMemberAction;
  const [state, formAction, pending] = useActionState(
    action,
    initialMemberOnboardingActionState,
  );
  const [role, setRole] = useState<UserRole>(
    mode === "create_guest" ? "guest" : "member",
  );
  const isGuest = role === "guest";
  const availableRoles = canManageAdminRole
    ? roles
    : roles.filter((option) => option !== "admin");

  return (
    <form action={formAction} className="space-y-5">
      <label className="block">
        <span className="text-sm font-semibold text-[var(--workspace-text)]">
          {t("email")}
        </span>
        <input
          autoComplete="email"
          className="mt-2 min-h-11 w-full rounded-lg border border-[var(--workspace-border-strong)] bg-[var(--workspace-surface)] px-3 text-sm outline-none focus:border-[var(--workspace-focus)]"
          disabled={pending}
          maxLength={254}
          name="email"
          required
          type="email"
        />
      </label>

      <label className="block">
        <span className="text-sm font-semibold text-[var(--workspace-text)]">
          {t("displayName")}
        </span>
        <input
          autoComplete="name"
          className="mt-2 min-h-11 w-full rounded-lg border border-[var(--workspace-border-strong)] bg-[var(--workspace-surface)] px-3 text-sm outline-none focus:border-[var(--workspace-focus)]"
          disabled={pending}
          maxLength={120}
          name="display_name"
          required={mode !== "invite"}
        />
        {mode === "invite" ? (
          <span className="mt-1 block text-xs text-[var(--workspace-text-muted)]">
            {t("optional")}
          </span>
        ) : null}
      </label>

      {mode === "create_guest" ? (
        <input name="role" type="hidden" value="guest" />
      ) : (
        <label className="block">
          <span className="text-sm font-semibold text-[var(--workspace-text)]">
            {t("role")}
          </span>
          <select
            className="mt-2 min-h-11 w-full rounded-lg border border-[var(--workspace-border-strong)] bg-[var(--workspace-surface)] px-3 text-sm outline-none focus:border-[var(--workspace-focus)]"
            disabled={pending}
            name="role"
            value={role}
            onChange={(event) => setRole(event.target.value as UserRole)}
          >
            {availableRoles.map((option) => (
              <option key={option} value={option}>
                {t(`roles.${option}`)}
              </option>
            ))}
          </select>
        </label>
      )}

      {!canManageAdminRole && mode !== "create_guest" ? (
        <p className="rounded-lg border border-[var(--workspace-border)] bg-[var(--workspace-surface-muted)] px-4 py-3 text-sm text-[var(--workspace-text-muted)]">
          {t("adminManagementRestricted")}
        </p>
      ) : null}

      <EnsembleAssignmentFields
        disabled={pending}
        ensembles={ensembles}
        key={role}
        role={role}
      />

      {isGuest ? (
        <fieldset className="space-y-3 rounded-lg border border-[var(--workspace-border)] bg-[var(--workspace-surface-muted)] p-4">
          <legend className="px-1 text-sm font-semibold text-[var(--workspace-text)]">
            {t("guestAccess")}
          </legend>
          <label className="flex items-start gap-3 text-sm text-[var(--workspace-text-muted)]">
            <input
              className="mt-1 size-4"
              disabled={pending}
              name="guest_can_view_sheet_music"
              type="checkbox"
            />
            <span>{t("guestSheetMusic")}</span>
          </label>
          <label className="block">
            <span className="text-sm font-semibold text-[var(--workspace-text)]">
              {t("guestExpiry")}
            </span>
            <input
              className="mt-2 min-h-11 w-full rounded-lg border border-[var(--workspace-border-strong)] bg-[var(--workspace-surface)] px-3 text-sm outline-none focus:border-[var(--workspace-focus)]"
              disabled={pending}
              name="guest_access_expires_at"
              type="datetime-local"
            />
          </label>
        </fieldset>
      ) : null}

      {mode === "invite" ? null : (
        <div className="rounded-lg border border-[var(--workspace-border)] bg-[var(--workspace-surface-muted)] p-4">
          <input name="setup_method" type="hidden" value="secure_link" />
          <p className="text-sm font-semibold text-[var(--workspace-text)]">
            {t("secureSetupLink")}
          </p>
          <p className="mt-1 text-xs leading-5 text-[var(--workspace-text-muted)]">
            {t("secureSetupLinkDescription")}
          </p>
        </div>
      )}

      {state.message ? (
        <p
          aria-live="assertive"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-900"
          role="alert"
        >
          {state.message}
        </p>
      ) : null}

      <button
        className="min-h-11 rounded-lg bg-[var(--workspace-accent)] px-5 py-2.5 text-sm font-semibold text-[var(--workspace-on-accent)] disabled:opacity-60"
        disabled={pending}
        type="submit"
      >
        {pending ? t("submitting") : t(`submit.${mode}`)}
      </button>
    </form>
  );
}

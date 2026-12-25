"use client";

import { useActionState } from "react";
import { useTranslations } from "next-intl";
import {
  completeAccountSetupAction,
  type AccountSetupState,
} from "@/lib/actions/account-setup";
import { MINIMUM_PASSWORD_LENGTH } from "@/lib/password-policy";

const initialState: AccountSetupState = {};

export function AccountSetupForm({
  requiresDisplayName,
  requiresPassword = true,
}: {
  requiresDisplayName: boolean;
  requiresPassword?: boolean;
}) {
  const t = useTranslations("auth");
  const [state, action, pending] = useActionState(
    completeAccountSetupAction,
    initialState,
  );

  return (
    <form action={action} className="space-y-4">
      {requiresDisplayName ? (
        <label className="block">
          <span className="text-sm font-semibold text-[var(--workspace-text)]">
            {t("name")}
          </span>
          <input
            autoComplete="name"
            className="mt-2 min-h-12 w-full rounded-lg border border-[var(--workspace-border-strong)] bg-[var(--workspace-surface)] px-4 text-base outline-none focus:border-[var(--workspace-focus)]"
            disabled={pending}
            maxLength={120}
            name="display_name"
            required
          />
        </label>
      ) : null}
      {requiresPassword ? (
        <>
          <label className="block">
            <span className="text-sm font-semibold text-[var(--workspace-text)]">
              {t("newPassword")}
            </span>
            <input
              autoComplete="new-password"
              className="mt-2 min-h-12 w-full rounded-lg border border-[var(--workspace-border-strong)] bg-[var(--workspace-surface)] px-4 text-base outline-none focus:border-[var(--workspace-focus)]"
              disabled={pending}
              minLength={MINIMUM_PASSWORD_LENGTH}
              name="password"
              required
              type="password"
            />
          </label>
          <label className="block">
            <span className="text-sm font-semibold text-[var(--workspace-text)]">
              {t("confirmNewPassword")}
            </span>
            <input
              autoComplete="new-password"
              className="mt-2 min-h-12 w-full rounded-lg border border-[var(--workspace-border-strong)] bg-[var(--workspace-surface)] px-4 text-base outline-none focus:border-[var(--workspace-focus)]"
              disabled={pending}
              minLength={MINIMUM_PASSWORD_LENGTH}
              name="password_confirmation"
              required
              type="password"
            />
          </label>
          <p className="text-xs leading-5 text-[var(--workspace-text-muted)]">
            {t("passwordRequirement")}
          </p>
        </>
      ) : (
        <p className="text-sm text-[var(--workspace-text-muted)]">
          {t("passwordAlreadySet")}
        </p>
      )}
      {state.message ? (
        <p
          aria-live="assertive"
          className="rounded-lg bg-[var(--workspace-warning-soft)] px-4 py-3 text-sm text-[var(--workspace-warning)]"
          role="alert"
        >
          {state.message}
        </p>
      ) : null}
      <button
        className="min-h-12 w-full rounded-lg bg-[var(--workspace-accent)] px-5 py-3 font-semibold text-[var(--workspace-on-accent)] disabled:opacity-60"
        disabled={pending}
        type="submit"
      >
        {pending ? t("updatingPassword") : t("completeAccountSetup")}
      </button>
    </form>
  );
}

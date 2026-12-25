"use client";

import { useActionState } from "react";
import { useTranslations } from "next-intl";
import {
  resetPasswordAction,
  type ResetPasswordState,
} from "@/lib/actions/password-recovery";
import { MINIMUM_PASSWORD_LENGTH } from "@/lib/password-policy";

const initialState: ResetPasswordState = {};

export function ResetPasswordForm() {
  const [state, formAction, pending] = useActionState(
    resetPasswordAction,
    initialState,
  );
  const t = useTranslations("auth");

  return (
    <form action={formAction} className="space-y-4">
      <label className="block">
        <span className="text-sm font-semibold text-[var(--workspace-text)]">
          {t("newPassword")}
        </span>
        <input
          className="mt-2 min-h-12 w-full rounded-lg border border-[var(--workspace-border-strong)] bg-[var(--workspace-surface)] px-4 text-base text-[var(--workspace-text)] outline-none focus:border-[var(--workspace-focus)] focus:ring-2 focus:ring-[var(--workspace-focus)]/20 disabled:opacity-60"
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={MINIMUM_PASSWORD_LENGTH}
          disabled={pending}
          required
        />
      </label>
      <label className="block">
        <span className="text-sm font-semibold text-[var(--workspace-text)]">
          {t("confirmNewPassword")}
        </span>
        <input
          className="mt-2 min-h-12 w-full rounded-lg border border-[var(--workspace-border-strong)] bg-[var(--workspace-surface)] px-4 text-base text-[var(--workspace-text)] outline-none focus:border-[var(--workspace-focus)] focus:ring-2 focus:ring-[var(--workspace-focus)]/20 disabled:opacity-60"
          name="password_confirmation"
          type="password"
          autoComplete="new-password"
          minLength={MINIMUM_PASSWORD_LENGTH}
          disabled={pending}
          required
        />
      </label>
      <p className="text-xs leading-5 text-[var(--workspace-text-muted)]">
        {t("passwordRequirement")}
      </p>
      <div aria-live="polite">
        {state.message ? (
          <p
            className="rounded-lg bg-[var(--workspace-warning-soft)] px-4 py-3 text-sm text-[var(--workspace-warning)]"
            role="alert"
          >
            {state.message}
          </p>
        ) : null}
      </div>
      <button
        className="min-h-12 w-full rounded-lg bg-[var(--workspace-accent)] px-5 py-3 font-semibold text-[var(--workspace-on-accent)] disabled:opacity-60"
        type="submit"
        disabled={pending}
      >
        {pending ? t("updatingPassword") : t("updatePassword")}
      </button>
    </form>
  );
}

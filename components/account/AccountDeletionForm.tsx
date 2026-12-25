"use client";

import { useActionState, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import {
  requestAccountDeletionAction,
  type AccountDeletionResult,
} from "@/lib/actions/account-deletion";
import { clearChoirspacePwaStorage } from "@/lib/pwa-cleanup";

/**
 * The account-level destructive action.
 *
 * Three independent things are required before the request is sent, and none of
 * them substitutes for another: the person must arm the form (so the fields are
 * not sitting there ready to be submitted by a stray click), type the
 * confirmation word, and enter their password, which the server verifies as a
 * real credential rather than as a typed phrase.
 *
 * On success every session for the account has already been revoked server-side.
 * This clears the local caches the PWA keeps -- the same cleanup sign-out
 * performs -- and then leaves for the closed-account page.
 */
export function AccountDeletionForm() {
  const t = useTranslations("accountDeletion");
  const buttons = useTranslations("buttons");
  const [armed, setArmed] = useState(false);
  const [result, formAction, pending] = useActionState<
    AccountDeletionResult | null,
    FormData
  >(requestAccountDeletionAction, null);

  useEffect(() => {
    if (result?.status !== "requested") {
      return;
    }

    void clearChoirspacePwaStorage().finally(() => {
      // Discard the authenticated document and its in-memory state, including
      // the form history entry, once private offline data has been cleared.
      window.location.replace("/account-deleted");
    });
  }, [result?.status]);

  return (
    <section className="overflow-hidden rounded-xl border border-[var(--danger-border)] bg-[var(--workspace-surface)] shadow-[var(--workspace-shadow)]">
      <div className="border-b border-[var(--danger-border)] bg-[var(--danger-surface)] px-4 py-3 sm:px-5">
        <h2 className="font-semibold text-[var(--danger-text)]">
          {t("title")}
        </h2>
        <p className="mt-1 text-sm leading-6 text-[var(--danger-text)]">
          {t("scopeWarning")}
        </p>
      </div>

      <div className="space-y-4 p-4 sm:p-5">
        <ul className="space-y-2 text-sm leading-6 text-[var(--workspace-text-muted)]">
          <li>{t("consequences.memberships")}</li>
          <li>{t("consequences.personalData")}</li>
          <li>{t("consequences.attendance")}</li>
          <li>{t("consequences.irreversible")}</li>
        </ul>

        {result?.status === "blocked_sole_owner" ? (
          <div
            className="rounded-lg border border-[var(--warning-border)] bg-[var(--workspace-warning-soft)] px-4 py-3 text-sm leading-6 text-[var(--workspace-warning)]"
            role="alert"
          >
            <p>{t("blocked.soleOwner")}</p>
            <p className="mt-2">{t("blocked.soleOwnerRemedy")}</p>
          </div>
        ) : null}

        {result?.status === "error" ? (
          <p
            className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-surface)] px-4 py-3 text-sm leading-6 text-[var(--danger-text)]"
            role="alert"
          >
            {t(`errors.${result.error}`)}
          </p>
        ) : null}

        {armed ? (
          <form action={formAction} className="space-y-4">
            <div>
              <label
                className="block text-sm font-semibold text-[var(--workspace-text)]"
                htmlFor="account-deletion-password"
              >
                {t("passwordLabel")}
              </label>
              <p className="mt-1 text-sm text-[var(--workspace-text-muted)]">
                {t("passwordHint")}
              </p>
              <input
                autoComplete="current-password"
                className="mt-2 min-h-11 w-full rounded-lg border border-[var(--workspace-border)] bg-[var(--workspace-surface)] px-3 py-2 text-sm text-[var(--workspace-text)]"
                id="account-deletion-password"
                name="password"
                required
                type="password"
              />
            </div>

            <div>
              <label
                className="block text-sm font-semibold text-[var(--workspace-text)]"
                htmlFor="account-deletion-confirmation"
              >
                {t("confirmationLabel")}
              </label>
              <p className="mt-1 text-sm text-[var(--workspace-text-muted)]">
                {t("confirmationHint")}
              </p>
              <input
                autoComplete="off"
                className="mt-2 min-h-11 w-full rounded-lg border border-[var(--workspace-border)] bg-[var(--workspace-surface)] px-3 py-2 text-sm text-[var(--workspace-text)]"
                autoCapitalize="none"
                spellCheck={false}
                id="account-deletion-confirmation"
                name="confirm_account_deletion"
                required
                type="text"
              />
            </div>

            <div className="flex flex-wrap gap-3">
              <button
                className="min-h-11 rounded-lg bg-[var(--workspace-danger)] px-4 py-2 text-sm font-semibold text-[var(--workspace-on-accent)] disabled:opacity-60"
                disabled={pending}
                type="submit"
              >
                {pending ? t("submitting") : t("submit")}
              </button>
              <button
                className="min-h-11 rounded-lg border border-[var(--workspace-border)] px-4 py-2 text-sm font-semibold text-[var(--workspace-text)] disabled:opacity-60"
                disabled={pending}
                onClick={() => setArmed(false)}
                type="button"
              >
                {buttons("cancel")}
              </button>
            </div>
          </form>
        ) : (
          <button
            className="min-h-11 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-surface)] px-4 py-2 text-sm font-semibold text-[var(--danger-text)]"
            onClick={() => setArmed(true)}
            type="button"
          >
            {t("start")}
          </button>
        )}
      </div>
    </section>
  );
}

"use client";

import { useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { requestPasswordRecoveryLinkAction } from "@/lib/actions/request-password-recovery";
import { assertClientMutationAllowedAction } from "@/lib/actions/write-freeze";
import { requestAccountSetupLinkAction } from "@/lib/actions/account-setup";

type RequestState = "idle" | "pending" | "success" | "error" | "rate-limited";

export function ForgotPasswordForm({ setup = false }: { setup?: boolean }) {
  const t = useTranslations("auth");
  const [requestState, setRequestState] = useState<RequestState>("idle");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setRequestState("pending");

    const formData = new FormData(event.currentTarget);
    const email = String(formData.get("email") ?? "").trim();

    try {
      await assertClientMutationAllowedAction();
      if (setup) {
        const result = await requestAccountSetupLinkAction(email);
        setRequestState(result.error ? "error" : "success");
        return;
      }
      const result = await requestPasswordRecoveryLinkAction(email);
      setRequestState(result.rateLimited ? "rate-limited" : result.error ? "error" : "success");
    } catch {
      setRequestState("error");
    }
  }

  return (
    <form className="space-y-4" onSubmit={handleSubmit}>
      <label className="block">
        <span className="text-sm font-semibold text-[var(--workspace-text)]">
          {t("email")}
        </span>
        <input
          className="mt-2 min-h-12 w-full rounded-lg border border-[var(--workspace-border-strong)] bg-[var(--workspace-surface)] px-4 text-base text-[var(--workspace-text)] outline-none focus:border-[var(--workspace-focus)] focus:ring-2 focus:ring-[var(--workspace-focus)]/20 disabled:opacity-60"
          name="email"
          type="email"
          autoComplete="email"
          disabled={requestState === "pending"}
          required
        />
      </label>
      <div aria-live="polite">
        {requestState === "success" ? (
          <p
            className="rounded-lg border border-[var(--workspace-success-border)] bg-[var(--workspace-success-soft)] px-4 py-3 text-sm text-[var(--workspace-success)]"
            role="status"
          >
            {t(setup ? "setupLinkRequested" : "passwordResetRequested")}
          </p>
        ) : null}
        {requestState === "error" || requestState === "rate-limited" ? (
          <p
            className="rounded-lg bg-[var(--workspace-warning-soft)] px-4 py-3 text-sm text-[var(--workspace-warning)]"
            role="alert"
          >
            {t(requestState === "rate-limited" ? "passwordResetRateLimited" : setup ? "setupLinkRequestFailed" : "passwordResetRequestFailed")}
          </p>
        ) : null}
      </div>
      <button
        className="min-h-12 w-full rounded-lg bg-[var(--workspace-accent)] px-5 py-3 font-semibold text-[var(--workspace-on-accent)] disabled:opacity-60"
        type="submit"
        disabled={requestState === "pending"}
      >
        {requestState === "pending"
          ? t(setup ? "sendingSetupLink" : "sendingPasswordReset")
          : t(setup ? "sendSetupLink" : "sendPasswordReset")}
      </button>
    </form>
  );
}

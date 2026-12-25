"use client";

import { useActionState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { loginAction, type LoginState } from "@/lib/actions/auth";

type LoginFormProps = {
  next: string;
};

const initialState: LoginState = {};

export function LoginForm({
  next,
}: LoginFormProps) {
  const [state, formAction, pending] = useActionState(loginAction, initialState);
  const t = useTranslations("auth");

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="next" value={next} />
      <label className="block">
        <span className="text-sm font-semibold text-[var(--workspace-text)]">{t("email")}</span>
        <input
          className="mt-2 min-h-12 w-full rounded-lg border border-[var(--workspace-border-strong)] bg-[var(--workspace-surface)] px-4 text-base text-[var(--workspace-text)] outline-none focus:border-[var(--workspace-focus)] focus:ring-2 focus:ring-[var(--workspace-focus)]/20"
          name="email"
          type="email"
          autoComplete="email"
          required
        />
      </label>
      <label className="block">
        <span className="text-sm font-semibold text-[var(--workspace-text)]">{t("password")}</span>
        <input
          className="mt-2 min-h-12 w-full rounded-lg border border-[var(--workspace-border-strong)] bg-[var(--workspace-surface)] px-4 text-base text-[var(--workspace-text)] outline-none focus:border-[var(--workspace-focus)] focus:ring-2 focus:ring-[var(--workspace-focus)]/20"
          name="password"
          type="password"
          autoComplete="current-password"
          required
        />
      </label>
      <p className="text-right text-sm">
        <Link
          className="font-semibold text-[var(--workspace-accent-text)]"
          href="/forgot-password"
        >
          {t("forgotPasswordLink")}
        </Link>
        <Link
          className="block pt-2 text-sm font-semibold text-[var(--workspace-accent-text)]"
          href="/account-setup"
        >
          {t("finishAccountSetup")}
        </Link>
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
        {pending ? t("signingIn") : t("signIn")}
      </button>
    </form>
  );
}

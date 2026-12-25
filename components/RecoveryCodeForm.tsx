"use client";

import { useRef, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";

export function RecoveryCodeForm({ recoveryIntent }: { recoveryIntent: string }) {
  const t = useTranslations("auth");
  const pending = useRef(false);
  const [phase, setPhase] = useState<"idle" | "working" | "error">("idle");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    pending.current = true;
    setPhase("working");
    const data = new FormData(event.currentTarget);
    try {
      const response = await fetch("/auth/recovery-session", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: data.get("email"), token: data.get("token"), recoveryIntent }),
      });
      if (!response.ok) throw new Error("recovery_verification_failed");
      window.location.replace("/reset-password");
    } catch {
      pending.current = false;
      setPhase("error");
    }
  }

  return (
    <form className="space-y-4" onSubmit={submit}>
      <p className="text-sm text-[var(--workspace-text-muted)]">{t("recoveryCodeDescription")}</p>
      <label className="block text-sm font-semibold">
        {t("email")}
        <input className="mt-2 min-h-12 w-full rounded-lg border border-[var(--workspace-border-strong)] bg-[var(--workspace-surface)] px-4 text-base" name="email" type="email" autoComplete="email" maxLength={254} required disabled={phase === "working"} />
      </label>
      <label className="block text-sm font-semibold">
        {t("recoveryCode")}
        <input className="mt-2 min-h-12 w-full rounded-lg border border-[var(--workspace-border-strong)] bg-[var(--workspace-surface)] px-4 text-base" name="token" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6,10}" minLength={6} maxLength={10} required disabled={phase === "working"} />
      </label>
      {phase === "error" ? <p role="alert" className="text-sm text-[var(--workspace-warning)]">{t("recoveryCodeFailed")}</p> : null}
      <button className="min-h-12 w-full rounded-lg bg-[var(--workspace-accent)] px-4 py-3 font-semibold text-[var(--workspace-on-accent)] disabled:opacity-60" type="submit" disabled={phase === "working"}>
        {t(phase === "working" ? "confirmingSecureLink" : "verifyRecoveryCode")}
      </button>
      <a className="inline-flex min-h-11 items-center underline" href="/forgot-password">{t("sendPasswordReset")}</a>
    </form>
  );
}

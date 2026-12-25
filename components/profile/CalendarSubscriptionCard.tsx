"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import {
  createCalendarSubscriptionAction,
  revealCalendarSubscriptionAction,
  revokeCalendarSubscriptionAction,
  type CalendarSubscriptionActionResult,
} from "@/lib/actions/calendar-subscription";

type SubscriptionLinks = Readonly<{
  httpsUrl: string;
  webcalUrl: string;
}>;

type PendingOperation = "create" | "regenerate" | "reveal" | "revoke";

export function CalendarSubscriptionCard({
  initialActive,
  organizationId,
}: {
  initialActive: boolean;
  organizationId: string;
}) {
  const t = useTranslations("profile.calendarSubscription");
  const [active, setActive] = useState(initialActive);
  const [links, setLinks] = useState<SubscriptionLinks | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [pendingOperation, setPendingOperation] =
    useState<PendingOperation | null>(null);
  const [isPending, startTransition] = useTransition();

  function runAction(
    action: (organizationId: string) => Promise<CalendarSubscriptionActionResult>,
    operation: PendingOperation,
  ) {
    setError(null);
    setCopied(false);
    setPendingOperation(operation);
    startTransition(async () => {
      try {
        const result = await action(organizationId);
        if (!result.ok) {
          setError(
            result.error === "not_available"
              ? t("errors.notAvailable")
              : t("errors.failed"),
          );
          return;
        }

        setActive(result.active);
        setLinks(
          result.active
            ? { httpsUrl: result.httpsUrl, webcalUrl: result.webcalUrl }
            : null,
        );
      } catch {
        setError(t("errors.failed"));
      } finally {
        setPendingOperation(null);
      }
    });
  }

  async function copyLink() {
    if (!links) return;
    setError(null);
    try {
      await navigator.clipboard.writeText(links.httpsUrl);
      setCopied(true);
    } catch {
      setError(t("errors.copyFailed"));
    }
  }

  function regenerate() {
    if (window.confirm(t("confirmRegenerate"))) {
      runAction(createCalendarSubscriptionAction, "regenerate");
    }
  }

  function revoke() {
    if (window.confirm(t("confirmRevoke"))) {
      runAction(revokeCalendarSubscriptionAction, "revoke");
    }
  }

  return (
    <section className="overflow-hidden rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] shadow-[var(--workspace-shadow)]">
      <div className="border-b border-[var(--workspace-border)] px-4 py-3 sm:px-5">
        <h2 className="font-semibold text-slate-950">{t("title")}</h2>
        <p className="mt-1 text-sm leading-6 text-slate-600">
          {t("description")}
        </p>
      </div>
      <div className="space-y-4 px-4 py-4 sm:px-5">
        <p className="text-sm text-slate-700">
          {active ? t("active") : t("inactive")}
        </p>

        {links ? (
          <div className="space-y-2">
            <label
              className="block text-sm font-semibold text-slate-800"
              htmlFor="calendar-subscription-url"
            >
              {t("subscriptionUrl")}
            </label>
            <input
              className="min-h-11 min-w-0 w-full rounded-lg border border-[var(--workspace-border)] bg-white px-3 py-2 font-mono text-sm text-slate-900"
              id="calendar-subscription-url"
              onFocus={(event) => event.currentTarget.select()}
              readOnly
              type="url"
              value={links.httpsUrl}
            />
            <div className="grid grid-cols-2 gap-2">
              <button
                className="inline-flex min-h-11 min-w-0 items-center justify-center rounded-lg bg-[var(--workspace-accent)] px-3 py-2 text-center text-sm font-semibold text-white disabled:opacity-60"
                disabled={isPending}
                onClick={copyLink}
                type="button"
              >
                {copied ? t("copied") : t("copy")}
              </button>
              <a
                className="inline-flex min-h-11 min-w-0 items-center justify-center rounded-lg border border-[var(--workspace-border)] px-3 py-2 text-center text-sm font-semibold text-[var(--workspace-text)]"
                href={links.webcalUrl}
              >
                {t("openCalendar")}
              </a>
            </div>
          </div>
        ) : null}

        <div className="grid grid-cols-2 gap-2">
          {!active ? (
            <button
              className="col-span-2 inline-flex min-h-11 min-w-0 items-center justify-center rounded-lg bg-[var(--workspace-accent)] px-3 py-2 text-center text-sm font-semibold text-white disabled:opacity-60"
              disabled={isPending}
              onClick={() =>
                runAction(createCalendarSubscriptionAction, "create")
              }
              type="button"
            >
              {pendingOperation === "create" ? t("creating") : t("create")}
            </button>
          ) : !links ? (
            <button
              className="col-span-2 inline-flex min-h-11 min-w-0 items-center justify-center rounded-lg bg-[var(--workspace-accent)] px-3 py-2 text-center text-sm font-semibold text-white disabled:opacity-60"
              disabled={isPending}
              onClick={() =>
                runAction(revealCalendarSubscriptionAction, "reveal")
              }
              type="button"
            >
              {pendingOperation === "reveal" ? t("showing") : t("showLink")}
            </button>
          ) : null}

          {active ? (
            <>
              <button
                className="inline-flex min-h-11 min-w-0 items-center justify-center rounded-lg border border-[var(--workspace-border)] px-3 py-2 text-center text-sm font-semibold text-[var(--workspace-text)] disabled:opacity-60"
                disabled={isPending}
                onClick={regenerate}
                type="button"
              >
                {pendingOperation === "regenerate"
                  ? t("regenerating")
                  : t("regenerate")}
              </button>
              <button
                className="inline-flex min-h-11 min-w-0 items-center justify-center rounded-lg border border-[var(--danger-border)] bg-[var(--danger-surface)] px-3 py-2 text-center text-sm font-semibold text-[var(--danger-text)] disabled:opacity-60"
                disabled={isPending}
                onClick={revoke}
                type="button"
              >
                {pendingOperation === "revoke" ? t("revoking") : t("revoke")}
              </button>
            </>
          ) : null}
        </div>

        {error ? (
          <p aria-live="polite" className="text-sm font-medium text-red-700">
            {error}
          </p>
        ) : null}

        <details key={active ? "active" : "inactive"} open={active} className="rounded-lg bg-slate-50 px-3 text-sm leading-6 text-slate-700">
          <summary className="min-h-11 cursor-pointer py-2.5 font-semibold text-slate-900">{t("guideTitle")}</summary>
          <ul className="list-disc space-y-1 pb-3 pl-5">
            <li>{t("appleGuide")}</li>
            <li>{t("googleGuide")}</li>
            <li>{t("outlookGuide")}</li>
          </ul>
        </details>
        <p className="text-xs leading-5 text-slate-500">
          {t("securityNote")}
        </p>
      </div>
    </section>
  );
}

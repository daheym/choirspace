"use client";

import { readDownloadPreference, setDownloadPreference, type DownloadPreference } from "@/lib/offline/download-preference";
import { useEffect, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { createTranslator, NextIntlClientProvider } from "next-intl";
import { InstallAppCard } from "@/components/InstallAppCard";
import { type AppLocale } from "@/i18n/config";
import { applyBrowserLocale } from "@/i18n/browser-locale";
import { completeAccountSetup, saveAccountLocale } from "@/lib/actions/first-use";
import { accountSetupStep } from "@/lib/onboarding/first-use";
import type { OfflinePartition } from "@/lib/pwa";

type Copy = {
  welcome: string; welcomeDescription: string; displayNameDescription: string;
  installTitle: string; installDescription: string; continueInBrowser: string;
  language: string; german: string; english: string; continue: string;
  displayName: string; done: string; loading: string; error: string;
  downloads: string; automatic: string; manual: string; unavailable: string;
  retry: string;
  display_name_required: string; display_name_too_long: string;
};

export function FirstUseGate({
  offlineEnabled, children, accountVersion, accountLocale, accountUnavailable,
  initialDisplayName, partition, messages, installMessages,
}: {
  offlineEnabled?: boolean;
  children: ReactNode;
  accountVersion: unknown;
  accountLocale: AppLocale;
  accountUnavailable: boolean;
  initialDisplayName: string;
  partition: OfflinePartition;
  messages: Record<AppLocale, Copy>;
  installMessages: Record<AppLocale, Record<string, string>>;
}) {
  const router = useRouter();
  const [step, setStep] = useState<"language" | "name" | "install" | "done">(
    () => accountSetupStep(accountVersion),
  );
  const [initialSetup] = useState(() => accountSetupStep(accountVersion) === "language");
  const completionStep = initialSetup ? "install" : "done";
  // A previous user's/browser's English preference must never set this default.
  const [locale, setLocale] = useState<AppLocale>(() => step === "language" ? "de" : accountLocale);
  const [displayName, setDisplayName] = useState(initialDisplayName);
  const [error, setError] = useState<keyof Copy | null>(null);
  const [busy, startTransition] = useTransition();
  const t = createTranslator({ locale, messages: messages[locale] });

  const [downloadChanged, setDownloadChanged] = useState(false);
  const [downloads, setDownloads] = useState<DownloadPreference | null>();
  useEffect(() => {
    if (!initialSetup || !offlineEnabled) return;
    let active = true;
    void readDownloadPreference(partition).then(value => {
      if (active) setDownloads(old => old ?? value);
    }).catch(() => { if (active) setDownloads(null); });
    return () => { active = false; };
  }, [initialSetup, offlineEnabled, partition]);

  async function submit() {
    setError(null);
    if (step === "language") {
      if (!(await saveAccountLocale(locale)).ok) throw new Error("locale_save_failed");
      applyBrowserLocale(locale);
      setStep("name");
      router.refresh();
    } else if (step === "name") {
      if (downloads && downloadChanged) await setDownloadPreference(partition, downloads);
      const result = await completeAccountSetup(partition.organizationId, { displayName });
      if (!result.ok) {
        setError(result.error === "display_name_required" || result.error === "display_name_too_long"
          ? result.error : "error");
        return;
      }
      setStep(completionStep);
      router.refresh();
    }
  }

  if (!accountUnavailable && step === "done") {
    return children;
  }
  const buttonClass = "min-h-12 rounded-lg bg-teal-700 px-5 py-3 font-semibold text-white disabled:opacity-60";
  return (
    <main className="flex min-h-dvh items-center justify-center bg-[var(--workspace-bg)] p-4" lang={locale}>
      <section className="w-full max-w-md space-y-6 rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-6 shadow-sm">
        {accountUnavailable ? <>
          <p role="alert">{t("error")}</p>
          <button className={buttonClass} onClick={() => router.refresh()}>{t("retry")}</button>
        </> : step === "install" ? null : <form className="space-y-6" onSubmit={(event) => {
          event.preventDefault();
          if (!busy) startTransition(async () => {
            try { await submit(); }
            catch { setError("error"); }
          });
        }}>
          {step === "language" ? <>
            <div className="space-y-3">
              <h1 className="text-2xl font-semibold">{t("welcome")}</h1>
              <p className="leading-7">{t("welcomeDescription")}</p>
            </div>
            <fieldset disabled={busy} className="space-y-4">
            <legend className="mb-4 font-semibold">{t("language")}</legend>
            {(["de", "en"] as const).map((value) => <label key={value} className="flex min-h-12 items-center gap-3 rounded-lg border border-slate-300 px-4">
              <input type="radio" name="locale" value={value} checked={locale === value} onChange={() => setLocale(value)} className="size-5 accent-teal-700" />
              {t(value === "de" ? "german" : "english")}
            </label>)}
          </fieldset>
          </> : step === "name" ? <>
            <h1 className="text-2xl font-semibold"><label htmlFor="onboarding-name">{t("displayName")}</label></h1>
            <p id="onboarding-name-description" className="leading-7">{t("displayNameDescription")}</p>
            {initialSetup && offlineEnabled && <fieldset disabled={busy}>
              <legend className="text-sm leading-6">{t("downloads")}</legend>
              {downloads ? (["automatic", "manual"] as const).map(mode =>
                <label className="flex min-h-11 items-center gap-2" key={mode}>
                  <input type="radio" name="download-mode" checked={downloads.mode === mode}
                    onChange={() => { setDownloads({ mode, paused: false }); setDownloadChanged(true); }} />{t(mode)}
                </label>) : downloads === null && <p role="status">{t("unavailable")}</p>}
            </fieldset>}
            <input id="onboarding-name" aria-describedby="onboarding-name-description" autoComplete="name" value={displayName} onChange={(event) => setDisplayName(event.target.value)} required disabled={busy} className="min-h-12 w-full rounded-lg border border-slate-300 px-4" />
          </> : null}
          {error ? <p role="alert" className="text-red-700">{t(error)}</p> : null}
          <button type="submit" disabled={busy} className={`${buttonClass} w-full`}>{t(busy ? "loading" : "continue")}</button>
        </form>}
        {/* Keep the card mounted so it captures install prompts during earlier steps. */}
        {initialSetup && !accountUnavailable ? <div hidden={step !== "install"} className="space-y-6">
          <h1 className="text-2xl font-semibold">{t("installTitle")}</h1>
          <p className="leading-7">{t("installDescription")}</p>
          <NextIntlClientProvider locale={locale} messages={{ profile: { installApp: installMessages[locale] } }}>
            <InstallAppCard />
          </NextIntlClientProvider>
          <button type="button" className={`${buttonClass} w-full`} onClick={() => setStep("done")}>{t("continueInBrowser")}</button>
        </div> : null}
      </section>
    </main>
  );
}

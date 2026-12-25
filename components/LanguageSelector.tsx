"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import {
  type AppLocale,
  defaultLocale,
  locales,
} from "@/i18n/config";
import { applyBrowserLocale } from "@/i18n/browser-locale";
import { saveAccountLocale } from "@/lib/actions/first-use";

type LanguageSelectorProps = {
  disabled?: boolean;
};

export function LanguageSelector({ disabled = false }: LanguageSelectorProps) {
  const locale = useLocale() as AppLocale;
  const selectedLocale = locale || defaultLocale;
  const router = useRouter();
  const t = useTranslations("profile");
  const [pendingLocale, setPendingLocale] = useState<AppLocale | null>(null);
  const [error, setError] = useState(false);

  async function chooseLocale(nextLocale: AppLocale) {
    if (disabled || pendingLocale) {
      return;
    }

    setPendingLocale(nextLocale);
    setError(false);
    try {
      if (!(await saveAccountLocale(nextLocale)).ok) throw new Error("locale_save_failed");
      applyBrowserLocale(nextLocale);
      router.refresh();
    } catch { setError(true); }
    finally { setPendingLocale(null); }
  }

  return (
    <div
      aria-disabled={disabled}
      aria-label={t("language")}
      className={`inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1 shadow-sm ${
        disabled ? "opacity-70" : ""
      }`}
      role="group"
      suppressHydrationWarning
    >
      {locales.map((availableLocale) => {
        const isSelected = selectedLocale === availableLocale;
        const localeLabel = availableLocale === "de" ? t("german") : t("english");
        const buttonStateClass = disabled
          ? isSelected
            ? "cursor-not-allowed bg-slate-200 text-slate-500"
            : "cursor-not-allowed text-slate-400"
          : isSelected
            ? "bg-teal-700 text-white"
            : "text-slate-600 hover:text-slate-950";

        return (
          <button
            aria-label={localeLabel}
            aria-pressed={isSelected}
            disabled={disabled || !!pendingLocale}
            className={`flex h-10 min-w-12 items-center justify-center rounded-md px-3 text-sm font-semibold leading-none ${buttonStateClass}`}
            key={availableLocale}
            onClick={() => chooseLocale(availableLocale)}
            suppressHydrationWarning
            title={localeLabel}
            type="button"
          >
            {availableLocale.toUpperCase()}
          </button>
        );
      })}
      {error ? <p role="alert">{t("errors.saveFailed")}</p> : null}
    </div>
  );
}

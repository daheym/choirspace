"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import {
  isAppLocale,
  localeCookieName,
  localeStorageKey,
  type AppLocale,
} from "@/i18n/config";
import { applyBrowserLocale } from "@/i18n/browser-locale";

const themeStorageKey = "choirspace-theme";
const cookieMaxAge = 365 * 24 * 60 * 60;

/** Restores local appearance choices after hydration. */
export function AppearanceHydrator({ accountLocale }: { accountLocale?: AppLocale }) {
  const router = useRouter();

  useEffect(() => {
    try {
      const savedTheme = window.localStorage.getItem(themeStorageKey);
      if (savedTheme === "dark" || savedTheme === "light") {
        document.documentElement.dataset.theme = savedTheme;
        document.cookie = `${themeStorageKey}=${savedTheme}; path=/; max-age=${cookieMaxAge}; samesite=lax`;
      }

      if (accountLocale) {
        applyBrowserLocale(accountLocale);
        return;
      }
      const savedLocale = window.localStorage.getItem(localeStorageKey);
      if (isAppLocale(savedLocale)) {
        const localeChanged = document.documentElement.lang !== savedLocale;
        document.cookie = `${localeCookieName}=${savedLocale}; path=/; max-age=${cookieMaxAge}; samesite=lax`;
        if (localeChanged) {
          router.refresh();
        }
      }
    } catch {
      // Cookie-rendered server defaults remain authoritative when browser
      // storage is unavailable.
    }
  }, [router, accountLocale]);

  return null;
}

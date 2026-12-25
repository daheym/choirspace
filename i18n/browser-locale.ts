"use client";
import { type AppLocale, localeCookieName, localeStorageKey } from "./config";

export function applyBrowserLocale(locale: AppLocale) {
  // Server preference/cookie remain usable when localStorage is unavailable.
  try { window.localStorage.setItem(localeStorageKey, locale); } catch {}
  document.cookie = `${localeCookieName}=${locale}; path=/; max-age=31536000; samesite=lax`;
  document.documentElement.lang = locale;
}

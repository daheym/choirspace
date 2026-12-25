export const locales = ["en", "de"] as const;

export type AppLocale = (typeof locales)[number];

export const defaultLocale: AppLocale = "de";
export const localeCookieName = "choirspace-locale";
export const localeStorageKey = "choirspace-locale";

export function isAppLocale(value: string | undefined | null): value is AppLocale {
  return locales.includes(value as AppLocale);
}

export function getValidLocale(value: string | undefined | null): AppLocale {
  return isAppLocale(value) ? value : defaultLocale;
}

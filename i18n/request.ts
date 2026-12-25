import { cookies } from "next/headers";
import { getRequestConfig } from "next-intl/server";
import { readAccountPreferences } from "@/lib/onboarding/account-preferences";
import {
  defaultLocale,
  getValidLocale,
  localeCookieName,
  isAppLocale,
} from "./config";

export default getRequestConfig(async ({ locale }) => {
  const cookieStore = await cookies();
  const account = await readAccountPreferences().catch(() => null);
  const accountLocale = account?.user?.user_metadata.locale;
  const selectedLocale = getValidLocale(
    (isAppLocale(accountLocale) ? accountLocale : locale) ??
      cookieStore.get(localeCookieName)?.value ??
      defaultLocale,
  );

  return {
    locale: selectedLocale,
    messages: (await import(`../messages/${selectedLocale}.json`)).default,
  };
});

import type { Metadata, Viewport } from "next";
import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import { cookies } from "next/headers";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getTranslations } from "next-intl/server";
import { AppearanceHydrator } from "@/components/AppearanceHydrator";
import { OfflineBanner } from "@/components/OfflineBanner";
import { PwaProvider } from "@/components/PwaProvider";
import { PwaSessionBoundary } from "@/components/PwaSessionBoundary";
import { RecoveryHashHandler } from "@/components/RecoveryHashHandler";
import { getProductPageTitle, PRODUCT_NAME } from "@/config/product";
import { PRODUCT_FALLBACK_LOGO_PATH } from "@/lib/organization/constants";
import { isWriteFreezeActive } from "@/lib/write-freeze";
import { readAccountPreferences } from "@/lib/onboarding/account-preferences";
import { isAppLocale } from "@/i18n/config";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("common");
  const defaultTitle = getProductPageTitle();
  const description = t("defaultMetadataDescription", {
    organizationName: PRODUCT_NAME,
  });

  return {
    applicationName: PRODUCT_NAME,
    appleWebApp: {
      capable: true,
      statusBarStyle: "black-translucent",
      title: PRODUCT_NAME,
    },
    title: {
      default: defaultTitle,
      template: `%s | ${PRODUCT_NAME}`,
    },
    description,
    openGraph: {
      description,
      siteName: PRODUCT_NAME,
      title: defaultTitle,
      type: "website",
    },
    formatDetection: {
      telephone: false,
    },
    icons: {
      apple: "/icons/apple-touch-icon.png",
      icon: PRODUCT_FALLBACK_LOGO_PATH,
      shortcut: PRODUCT_FALLBACK_LOGO_PATH,
    },
    manifest: "/manifest.webmanifest",
  };
}

export function generateViewport(): Viewport {
  return {
    themeColor: "#f5f8fa",
  };
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const [locale, cookieStore] = await Promise.all([getLocale(), cookies()]);
  const account = await readAccountPreferences().catch(() => null);
  const accountLocale = account?.user?.user_metadata.locale;
  const writeFreezeActive = isWriteFreezeActive();
  const theme = cookieStore.get("choirspace-theme")?.value === "dark"
    ? "dark"
    : "light";

  return (
    <html
      lang={locale}
      data-theme={theme}
      className={`${GeistSans.variable} ${GeistMono.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <head>
        <link rel="license" href="/licenses/SOURCES.txt" />
      </head>
      <body className="min-h-full bg-ivory-50 text-slate-950">
        <AppearanceHydrator accountLocale={isAppLocale(accountLocale) ? accountLocale : undefined} />
        <NextIntlClientProvider>
          <PwaProvider>
            <PwaSessionBoundary />
            {writeFreezeActive ? null : <RecoveryHashHandler />}
            <OfflineBanner />
            {children}
          </PwaProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}

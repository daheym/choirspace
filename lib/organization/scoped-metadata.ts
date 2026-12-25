import "server-only";

import type { Metadata } from "next";
import { getProductPageTitle, PRODUCT_NAME } from "@/config/product";
import { PRODUCT_FALLBACK_LOGO_PATH } from "@/lib/organization/constants";
import { getScopedBrandingFaviconUrl } from "@/lib/organization/favicon-url";
import type { OrganizationBranding } from "@/lib/organization/types";

export function buildScopedOrganizationMetadata({
  description,
  organization,
  organizationId,
  pageTitle,
}: Readonly<{
  description: string;
  organization: OrganizationBranding;
  organizationId: string;
  pageTitle?: string;
}>): Metadata {
  const defaultTitle = getProductPageTitle(organization.name, pageTitle);
  const faviconUrl = getScopedBrandingFaviconUrl(
    organizationId,
    organization,
  );

  return {
    description,
    icons: {
      apple: PRODUCT_FALLBACK_LOGO_PATH,
      icon: faviconUrl,
      shortcut: faviconUrl,
    },
    openGraph: {
      description,
      siteName: PRODUCT_NAME,
      title: defaultTitle,
      type: "website",
    },
    robots: {
      follow: false,
      googleBot: {
        follow: false,
        index: false,
        noarchive: true,
        noimageindex: true,
      },
      index: false,
      nocache: true,
    },
    title: {
      default: defaultTitle,
      template: `%s | ${organization.name} | ${PRODUCT_NAME}`,
    },
  };
}

import { PRODUCT_FALLBACK_LOGO_PATH } from "@/lib/organization/constants";

export function getOrganizationLogoSources(logoUrl: string | null) {
  return logoUrl && logoUrl !== PRODUCT_FALLBACK_LOGO_PATH
    ? [logoUrl, PRODUCT_FALLBACK_LOGO_PATH]
    : [PRODUCT_FALLBACK_LOGO_PATH];
}

export function organizationMonogram(name: string) {
  const words = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  if (words.length === 0) {
    return "C";
  }

  return words
    .slice(0, 2)
    .map((word) => word[0])
    .join("")
    .toLocaleUpperCase();
}

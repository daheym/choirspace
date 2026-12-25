export const PRODUCT_NAME = "Choirspace" as const;

export function getProductPageTitle(
  organizationName?: string | null,
  pageTitle?: string,
) {
  return [pageTitle, organizationName, PRODUCT_NAME].filter(Boolean).join(" | ");
}

export const ORGANIZATION_SETTINGS_ID =
  "00000000-0000-0000-0000-000000000001" as const;

export const ORGANIZATION_BRANDING_BUCKET = "organization-branding" as const;
export const ORGANIZATION_BRANDING_PREFIX =
  `organization/${ORGANIZATION_SETTINGS_ID}/` as const;

export const DEFAULT_ORGANIZATION_NAME = "Choir" as const;
export const PRODUCT_FALLBACK_LOGO_PATH = "/brand/choirspace-logo.svg" as const;

export const ORGANIZATION_LOGO_MAX_BYTES = 2 * 1024 * 1024;
export const ORGANIZATION_FAVICON_MAX_BYTES = 2 * 1024 * 1024;
export const ORGANIZATION_FAVICON_FETCH_TIMEOUT_MS = 5_000;
export const ORGANIZATION_LOGO_MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
] as const;

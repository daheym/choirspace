import { applicationProjectUrl, siteOrigin } from "./project-target.mjs";

const rawUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const rawSiteUrl = process.env.NEXT_PUBLIC_SITE_URL;
const supabaseKey =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export const SUPABASE_BUCKET = "choir-files";
export const RECORDINGS_BUCKET = "concert-recordings";
export { ORGANIZATION_BRANDING_BUCKET } from "@/lib/organization/constants";

function trustedOrigin(value: string | undefined, defaultProtocol = false) {
  if (!value) {
    return undefined;
  }

  const normalized = defaultProtocol && !value.includes("://")
    ? `https://${value}`
    : value;

  return siteOrigin(normalized);
}

export function resolveSiteUrl({
  nodeEnv = process.env.NODE_ENV,
  publicSiteUrl = rawSiteUrl,
  vercelEnvironment = process.env.VERCEL_ENV,
  vercelProductionUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL,
  vercelUrl = process.env.VERCEL_URL,
}: {
  nodeEnv?: string;
  publicSiteUrl?: string;
  vercelEnvironment?: string;
  vercelProductionUrl?: string;
  vercelUrl?: string;
} = {}) {
  if (vercelEnvironment === "preview" && vercelUrl) {
    return trustedOrigin(vercelUrl, true);
  }

  if (publicSiteUrl) {
    return trustedOrigin(publicSiteUrl);
  }

  if (vercelProductionUrl) {
    return trustedOrigin(vercelProductionUrl, true);
  }

  if (vercelUrl) {
    return trustedOrigin(vercelUrl, true);
  }

  return nodeEnv === "development" ? "http://localhost:3000" : undefined;
}

export function getSiteUrl() {
  return resolveSiteUrl();
}

export function getSupabaseConfig() {
  if (!rawUrl || !supabaseKey) {
    throw new Error(
      "NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY are required.",
    );
  }

  return {
    url: applicationProjectUrl(rawUrl, process.env.EXPECTED_SUPABASE_PROJECT_REF),
    key: supabaseKey,
  };
}

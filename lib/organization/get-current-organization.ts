import "server-only";

import { cache } from "react";
import { PRODUCT_NAME } from "@/config/product";
import {
  ORGANIZATION_SETTINGS_ID,
  ORGANIZATION_BRANDING_BUCKET,
  PRODUCT_FALLBACK_LOGO_PATH,
  ORGANIZATION_BRANDING_PREFIX,
} from "@/lib/organization/constants";
import type {
  OrganizationBranding,
  OrganizationBrandingContext,
} from "@/lib/organization/types";
import { createPrivilegedDatabaseClient } from "@/lib/supabase/service-config";
import { createClient } from "@/lib/supabase/server";
import type { ChoirContext } from "@/lib/access/organization-access";
import { resolveChoirContext } from "@/lib/access/choir-context";

const productBranding: OrganizationBranding = {
  id: "choirspace-product",
  name: PRODUCT_NAME,
  shortName: null,
  logoPath: PRODUCT_FALLBACK_LOGO_PATH,
  logoUrl: PRODUCT_FALLBACK_LOGO_PATH,
  locale: null,
  timezone: null,
  updatedAt: null,
};

export function getProductBranding(): OrganizationBranding {
  return productBranding;
}

export const getAuthenticatedOrganization = cache(
  async (): Promise<OrganizationBranding | null> => {
    const supabase = await createClient();
    let choirContext;
    try {
      choirContext = await resolveChoirContext();
    } catch {
      return null;
    }

    return loadMemberChoirBranding(choirContext, supabase);
  },
);

export async function getMemberChoirBranding(
  choirContext: ChoirContext,
  supabase?: Awaited<ReturnType<typeof createClient>>,
): Promise<OrganizationBranding> {
  return (
    (await loadMemberChoirBranding(choirContext, supabase)) ??
    productBranding
  );
}

export const getPublicChoirBranding = cache(
  async (): Promise<OrganizationBranding | null> => {
    try {
      const service = createPrivilegedDatabaseClient();
      const { data, error } = await service
        .from("organization_settings")
        .select("id, organization_name, logo_path, updated_at, is_active")
        .eq("id", ORGANIZATION_SETTINGS_ID)
        .eq("is_active", true)
        .maybeSingle();

      if (error || !data) {
        return null;
      }

      const logoPath = normalizeLogoPath(data.logo_path, data.id);
      return {
        id: data.id,
        name: data.organization_name.trim() || PRODUCT_NAME,
        shortName: null,
        logoPath,
        logoUrl: resolveLogoUrl(service, logoPath),
        locale: null,
        timezone: null,
        updatedAt: data.updated_at,
      };
    } catch {
      // Invalid configuration and unavailable rows fail closed to product branding.
      return null;
    }
  },
);

export const getOrganizationBrandingContext = cache(
  async (): Promise<OrganizationBrandingContext> => {
    const authenticatedOrganization = await getAuthenticatedOrganization();
    if (authenticatedOrganization) {
      return {
        source: "authenticated",
        organization: authenticatedOrganization,
      };
    }

    const publicChoir = await getPublicChoirBranding();
    if (publicChoir) {
      return {
        source: "choir",
        organization: publicChoir,
      };
    }

    return { source: "product", organization: null };
  },
);

// Presentation-only convenience helper. Choir authorization must continue to
// use getCurrentUserAndProfile()/requireAdmin(), never this branding object.
export const getOrganizationBranding = cache(async () => {
  const context = await getOrganizationBrandingContext();
  return context.organization ?? productBranding;
});

type OrganizationBrandingRow = {
  id: string;
  organization_name: string;
  organization_short_name: string | null;
  logo_path: string | null;
  locale: string | null;
  timezone: string | null;
  updated_at: string | null;
};

function mapOrganizationBranding(
  supabase: Awaited<ReturnType<typeof createClient>>,
  data: OrganizationBrandingRow,
): OrganizationBranding {
  const logoPath = normalizeLogoPath(data.logo_path, data.id);

  return {
    id: data.id,
    name: data.organization_name.trim() || PRODUCT_NAME,
    shortName: normalizeOptionalText(data.organization_short_name),
    logoPath,
    logoUrl: resolveLogoUrl(supabase, logoPath),
    locale: normalizeOptionalText(data.locale),
    timezone: normalizeOptionalText(data.timezone),
    updatedAt: data.updated_at,
  };
}

async function loadMemberChoirBranding(
  choirContext: ChoirContext,
  suppliedClient?: Awaited<ReturnType<typeof createClient>>,
): Promise<OrganizationBranding | null> {
  const supabase = suppliedClient ?? (await createClient());
  const { data, error } = await supabase
    .from("organization_settings")
    .select(
      "id, organization_name, organization_short_name, logo_path, locale, timezone, updated_at, is_active",
    )
    .eq("id", choirContext.organizationId)
    .eq("is_active", true)
    .maybeSingle();

  return error || !data || data.id !== choirContext.organizationId
    ? null
    : mapOrganizationBranding(supabase, data);
}

function normalizeOptionalText(value: string | null) {
  const normalized = value?.trim();
  return normalized || null;
}

function normalizeLogoPath(value: string | null, organizationId: string) {
  if (organizationId !== ORGANIZATION_SETTINGS_ID) return null;
  const normalized = normalizeOptionalText(value);

  if (normalized?.startsWith(ORGANIZATION_BRANDING_PREFIX)) {
    return normalized;
  }

  return null;
}

function resolveLogoUrl(
  supabase:
    | Awaited<ReturnType<typeof createClient>>
    | ReturnType<typeof createPrivilegedDatabaseClient>,
  logoPath: string | null,
) {
  if (!logoPath) {
    return null;
  }

  return supabase.storage
    .from(ORGANIZATION_BRANDING_BUCKET)
    .getPublicUrl(logoPath).data.publicUrl;
}

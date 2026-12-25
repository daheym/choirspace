export type OrganizationBranding = {
  id: string;
  name: string;
  shortName: string | null;
  logoPath: string | null;
  logoUrl: string | null;
  locale: string | null;
  timezone: string | null;
  updatedAt: string | null;
};

export type OrganizationBrandingContext =
  | {
      source: "authenticated";
      organization: OrganizationBranding;
    }
  | {
      source: "choir";
      organization: OrganizationBranding;
    }
  | {
      source: "product";
      organization: null;
    };

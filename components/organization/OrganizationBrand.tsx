import { PRODUCT_NAME } from "@/config/product";
import { OrganizationLogo } from "@/components/organization/OrganizationLogo";
import type { OrganizationBranding } from "@/lib/organization/types";

export function OrganizationBrand({
  logoAlt,
  organization,
  priority = false,
  textClassName = "",
}: {
  logoAlt: string;
  organization: OrganizationBranding;
  priority?: boolean;
  textClassName?: string;
}) {
  const isProductBrand = organization.id === "choirspace-product";

  return (
    <>
      <OrganizationLogo
        alt={logoAlt}
        logoUrl={organization.logoUrl}
        name={organization.name}
        priority={priority}
        size="md"
      />
      <span className={`leading-tight ${textClassName}`}>
        <span className="block text-sm font-bold tracking-[-0.01em]">
          {organization.name}
        </span>
        {isProductBrand ? null : (
          <span className="block text-[0.68rem] font-semibold uppercase tracking-[0.12em] text-[var(--workspace-text-muted)]">
            {PRODUCT_NAME}
          </span>
        )}
      </span>
    </>
  );
}

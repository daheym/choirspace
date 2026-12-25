import type { ReactNode } from "react";
import { getTranslations } from "next-intl/server";
import { LegalFooter } from "@/components/LegalFooter";
import { OrganizationBrand } from "@/components/organization/OrganizationBrand";
import { getProductBranding } from "@/lib/organization/get-current-organization";
import type { OrganizationBranding } from "@/lib/organization/types";

export async function WorkspaceAuthShell({
  children,
  description,
  organization: providedOrganization,
  title,
}: {
  children: ReactNode;
  description?: ReactNode;
  organization?: OrganizationBranding;
  title: ReactNode;
}) {
  const branding = await getTranslations("organizationBranding");
  const organization = providedOrganization ?? getProductBranding();

  return (
    <main className="flex min-h-screen items-center justify-center bg-[var(--workspace-bg)] px-4 py-10 sm:px-8">
      <div className="w-full max-w-md">
        <section className="w-full max-w-md rounded-2xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-5 shadow-[var(--workspace-shadow-raised)] sm:p-7">
          <div className="flex items-center gap-2.5">
            <OrganizationBrand
              logoAlt={branding("logoAlt", {
                organizationName: organization.name,
              })}
              organization={organization}
              priority
            />
          </div>
          <h1 className="mt-4 text-2xl font-bold tracking-[-0.025em] text-[var(--workspace-text)]">{title}</h1>
          {description ? <div className="mt-2 text-sm leading-6 text-[var(--workspace-text-muted)]">{description}</div> : null}
          <div className="mt-6">{children}</div>
        </section>
        <LegalFooter className="pb-0" />
      </div>
    </main>
  );
}

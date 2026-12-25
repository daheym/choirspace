"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { OrganizationLogo } from "@/components/organization/OrganizationLogo";
import { PRODUCT_NAME } from "@/config/product";
import type { AccessibleEnsemble } from "@/lib/ensemble/accessible-ensembles";
import type { OrganizationBranding } from "@/lib/organization/types";
import {
  parseEnsembleScopedPathname,
  replaceEnsembleInScopedPathname,
} from "@/lib/access/ensemble-route";

export function HeaderOrganizationContext({
  ensembles,
  homeHref,
  organization,
}: {
  ensembles: readonly AccessibleEnsemble[];
  homeHref: string;
  organization: OrganizationBranding;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const branding = useTranslations("organizationBranding");
  const ensembleRouting = useTranslations("ensembleRouting");
  const navigation = useTranslations("navigation");
  const scopedPath = parseEnsembleScopedPathname(pathname);
  const currentEnsemble =
    scopedPath?.organizationId === organization.id
      ? ensembles.find((ensemble) => ensemble.id === scopedPath.ensembleId)
      : undefined;
  const canSwitchEnsemble = Boolean(
    currentEnsemble && ensembles.length > 1,
  );
  const isProductBrand = organization.id === "choirspace-product";

  return (
    <div className="flex min-h-11 min-w-11 shrink items-center justify-center gap-2.5 py-1 text-[var(--workspace-text)] md:min-w-0 md:max-w-[13rem] md:justify-start xl:max-w-[18rem]">
      <Link
        aria-label={navigation("home")}
        className="shrink-0 rounded-lg"
        href={homeHref}
        prefetch={false}
      >
        <OrganizationLogo
          alt={branding("logoAlt", {
            organizationName: organization.name,
          })}
          logoUrl={organization.logoUrl}
          name={organization.name}
          priority
          size="md"
        />
      </Link>
      <span className="hidden min-w-0 leading-tight md:flex md:flex-col">
        <span
          className="truncate text-sm font-bold tracking-[-0.01em]"
          title={organization.name}
        >
          {organization.name}
        </span>
        {canSwitchEnsemble && currentEnsemble ? (
          <select
            aria-label={ensembleRouting("switch")}
            className="-ml-1 max-w-full cursor-pointer truncate border-0 bg-transparent py-0.5 pr-5 pl-1 text-xs font-semibold text-[var(--workspace-text)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--workspace-accent)]"
            onChange={(event) => {
              const selected = ensembles.find(
                (ensemble) => ensemble.id === event.target.value,
              );
              if (selected) {
                router.push(
                  replaceEnsembleInScopedPathname(
                    pathname,
                    organization.id,
                    selected.id,
                  ),
                );
              }
            }}
            title={ensembleRouting("switch")}
            value={currentEnsemble.id}
          >
            {ensembles.map((ensemble) => (
              <option key={ensemble.id} value={ensemble.id}>
                {formatEnsembleOption(ensemble)}
              </option>
            ))}
          </select>
        ) : null}
        {isProductBrand ? null : (
          <span className="truncate text-[0.68rem] font-semibold uppercase tracking-[0.12em] text-[var(--workspace-text-muted)]">
            {PRODUCT_NAME}
          </span>
        )}
      </span>
    </div>
  );
}

function formatEnsembleOption(ensemble: AccessibleEnsemble) {
  if (ensemble.shortName && ensemble.shortName !== ensemble.name) {
    return `${ensemble.name} (${ensemble.shortName})`;
  }

  return ensemble.name;
}

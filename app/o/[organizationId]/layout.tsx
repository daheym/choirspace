import type { Metadata } from "next";
import { headers } from "next/headers";
import { getTranslations } from "next-intl/server";
import { OrganizationScopedShell } from "@/components/organization/OrganizationScopedShell";
import { AccountSetupNotice } from "@/components/AccountSetupNotice";
import { buildScopedOrganizationMetadata } from "@/lib/organization/scoped-metadata";
import {
  getOrganizationSectionTitleKey,
  REQUEST_PATHNAME_HEADER,
} from "@/lib/request-pathname";
import { buildOrganizationRootPath } from "@/lib/access/organization-route";
import { getOrganizationRouteContextOrNotFound } from "./_route-context";

type OrganizationLayoutProps = Readonly<{
  children: React.ReactNode;
  params: Promise<{ organizationId: string }>;
}>;

export async function generateMetadata({
  params,
}: Pick<OrganizationLayoutProps, "params">): Promise<Metadata> {
  const { organizationId } = await params;
  const requestHeaders = await headers();
  if (
    requestHeaders.get(REQUEST_PATHNAME_HEADER) ===
    `/o/${organizationId}/register`
  ) {
    const t = await getTranslations("auth");

    return {
      title: t("register"),
      description: t("registrationRequiresInvitation"),
    };
  }

  const [routeContext, t, navigation] = await Promise.all([
    getOrganizationRouteContextOrNotFound(organizationId),
    getTranslations("common"),
    getTranslations("navigation"),
  ]);
  const sectionTitleKey = getOrganizationSectionTitleKey(
    requestHeaders.get(REQUEST_PATHNAME_HEADER),
    routeContext.organizationId,
  );

  return buildScopedOrganizationMetadata({
    description: t("defaultMetadataDescription", {
      organizationName: routeContext.organization.name,
    }),
    organization: routeContext.organization,
    organizationId: routeContext.organizationId,
    pageTitle: sectionTitleKey ? navigation(sectionTitleKey) : undefined,
  });
}

export default async function OrganizationLayout({
  children,
  params,
}: OrganizationLayoutProps) {
  const { organizationId } = await params;
  const requestHeaders = await headers();
  if (
    requestHeaders.get(REQUEST_PATHNAME_HEADER) ===
    `/o/${organizationId}/register`
  ) {
    return children;
  }

  const routeContext = await getOrganizationRouteContextOrNotFound(
    organizationId,
  );
  const homeHref = buildOrganizationRootPath(routeContext.organizationId);

  // This layout is shared by the member, Admin, and Owner routes and is reused
  // across client-side navigations between them, so the open workspace is
  // resolved from the live pathname inside the shell rather than here.
  return (
    <OrganizationScopedShell homeHref={homeHref} routeContext={routeContext}>
      <AccountSetupNotice
        accountSetupStatus={routeContext.choirContext.accountSetupStatus}
      />
      {children}
    </OrganizationScopedShell>
  );
}

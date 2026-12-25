import type { Metadata } from "next";
import type { ReactNode } from "react";
import { getTranslations } from "next-intl/server";
import { ScopedAdminMutationProvider } from "@/components/admin/ScopedAdminMutationProvider";
import { getOwnerRouteContextOrNotFound } from "./_route-context";

type OwnerLayoutProps = Readonly<{
  children: ReactNode;
  params: Promise<{ organizationId: string }>;
}>;

export async function generateMetadata({
  params,
}: Pick<OwnerLayoutProps, "params">): Promise<Metadata> {
  const { organizationId } = await params;
  const [, t] = await Promise.all([
    getOwnerRouteContextOrNotFound(organizationId),
    getTranslations("navigation"),
  ]);

  return { title: t("owner") };
}

export default async function OwnerLayout({
  children,
  params,
}: OwnerLayoutProps) {
  const { organizationId } = await params;
  const context = await getOwnerRouteContextOrNotFound(organizationId);

  return (
    <ScopedAdminMutationProvider organizationId={context.organizationId}>
      {children}
    </ScopedAdminMutationProvider>
  );
}

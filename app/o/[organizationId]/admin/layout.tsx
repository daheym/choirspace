import type { Metadata } from "next";
import type { ReactNode } from "react";
import { getTranslations } from "next-intl/server";
import { ScopedAdminMutationProvider } from "@/components/admin/ScopedAdminMutationProvider";
import { getAdminRouteContextOrNotFound } from "./_route-context";

type AdminLayoutProps = Readonly<{
  children: ReactNode;
  params: Promise<{ organizationId: string }>;
}>;

export async function generateMetadata({
  params,
}: Pick<AdminLayoutProps, "params">): Promise<Metadata> {
  const { organizationId } = await params;
  const [, t] = await Promise.all([
    getAdminRouteContextOrNotFound(organizationId),
    getTranslations("navigation"),
  ]);

  return { title: t("admin") };
}

export default async function AdminLayout({
  children,
  params,
}: AdminLayoutProps) {
  const { organizationId } = await params;
  const context = await getAdminRouteContextOrNotFound(organizationId);

  return (
    <ScopedAdminMutationProvider organizationId={context.organizationId}>
      {children}
    </ScopedAdminMutationProvider>
  );
}

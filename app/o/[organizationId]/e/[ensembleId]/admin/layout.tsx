import type { Metadata } from "next";
import type { ReactNode } from "react";
import { getTranslations } from "next-intl/server";
import { ScopedAdminMutationProvider } from "@/components/admin/ScopedAdminMutationProvider";
import { getEnsembleRouteContextOrNotFound } from "../_route-context";

type Props = Readonly<{
  children: ReactNode;
  params: Promise<{ ensembleId: string; organizationId: string }>;
}>;

export async function generateMetadata({ params }: Pick<Props, "params">): Promise<Metadata> {
  const { ensembleId, organizationId } = await params;
  const [, t] = await Promise.all([
    getEnsembleRouteContextOrNotFound(
      organizationId,
      ensembleId,
      "ensemble_rehearsals_management",
    ),
    getTranslations("navigation"),
  ]);
  return { title: t("admin") };
}

export default async function EnsembleAdminLayout({ children, params }: Props) {
  const { ensembleId, organizationId } = await params;
  const context = await getEnsembleRouteContextOrNotFound(
    organizationId,
    ensembleId,
    "ensemble_rehearsals_management",
  );

  return (
    <ScopedAdminMutationProvider
      ensembleId={context.ensembleId}
      organizationId={context.organizationId}
    >
      {children}
    </ScopedAdminMutationProvider>
  );
}

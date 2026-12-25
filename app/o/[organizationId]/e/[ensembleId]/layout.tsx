import type { Metadata } from "next";
import type { ReactNode } from "react";
import { getEnsembleRouteContextOrNotFound } from "./_route-context";

type EnsembleLayoutProps = Readonly<{
  children: ReactNode;
  params: Promise<{ ensembleId: string; organizationId: string }>;
}>;

export async function generateMetadata({
  params,
}: Pick<EnsembleLayoutProps, "params">): Promise<Metadata> {
  const { ensembleId, organizationId } = await params;
  const context = await getEnsembleRouteContextOrNotFound(
    organizationId,
    ensembleId,
  );

  return { title: context.ensemble.shortName ?? context.ensemble.name };
}

export default function EnsembleLayout({
  children,
}: EnsembleLayoutProps) {
  return children;
}

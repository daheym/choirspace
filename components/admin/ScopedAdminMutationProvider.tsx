"use client";

import { createContext, useContext, type ReactNode } from "react";

const ScopedAdminMutationContext = createContext<string | null>(null);
const ScopedEnsembleMutationContext = createContext<string | null>(null);

export function ScopedAdminMutationProvider({
  children,
  ensembleId,
  organizationId,
}: Readonly<{ children: ReactNode; ensembleId?: string; organizationId: string }>) {
  return (
    <ScopedAdminMutationContext value={organizationId}>
      <ScopedEnsembleMutationContext value={ensembleId ?? null}>
        {children}
      </ScopedEnsembleMutationContext>
    </ScopedAdminMutationContext>
  );
}

export function useScopedAdminOrganizationId() {
  const organizationId = useContext(ScopedAdminMutationContext);
  if (!organizationId) {
    throw new Error("Canonical Admin mutation context is unavailable.");
  }
  return organizationId;
}

export function useScopedAdminAction<Args extends unknown[], Result>(
  scopedAction: (organizationId: string, ...args: Args) => Result,
) {
  const organizationId = useScopedAdminOrganizationId();
  return scopedAction.bind(null, organizationId);
}

export function useScopedEnsembleAdminAction<Args extends unknown[], Result>(
  scopedAction: (
    organizationId: string,
    ensembleId: string,
    ...args: Args
  ) => Result,
) {
  const organizationId = useScopedAdminOrganizationId();
  const ensembleId = useContext(ScopedEnsembleMutationContext);
  if (!ensembleId) {
    throw new Error("Canonical Ensemble Admin mutation context is unavailable.");
  }

  return scopedAction.bind(null, organizationId, ensembleId);
}

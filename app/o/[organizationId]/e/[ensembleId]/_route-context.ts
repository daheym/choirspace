import { notFound } from "next/navigation";
import {
  EnsembleRouteContextError,
  getEnsembleRouteContext,
  type EnsembleCapability,
} from "@/lib/access/ensemble-route-context";

export async function getEnsembleRouteContextOrNotFound(
  organizationId: string,
  ensembleId: string,
  requiredCapability?: EnsembleCapability,
) {
  try {
    return await getEnsembleRouteContext(
      organizationId,
      ensembleId,
      requiredCapability,
    );
  } catch (error) {
    if (error instanceof EnsembleRouteContextError) {
      notFound();
    }

    throw error;
  }
}

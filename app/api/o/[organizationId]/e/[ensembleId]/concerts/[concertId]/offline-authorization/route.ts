import { NextResponse } from "next/server";
import { loadConcertMode } from "@/lib/concerts/concert-mode-server";
import { isCanonicalPwaUuid } from "@/lib/pwa";
import {
  getOrganizationRouteContext,
  OrganizationRouteContextError,
} from "@/lib/access/organization-route-context";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const noStoreHeaders = {
  "Cache-Control": "private, no-store, max-age=0, must-revalidate",
  Vary: "Cookie",
};

export async function GET(
  _request: Request,
  {
    params,
  }: {
    params: Promise<{
      concertId: string;
      ensembleId: string;
      organizationId: string;
    }>;
  },
) {
  const { concertId, ensembleId, organizationId } = await params;
  if (!isCanonicalPwaUuid(concertId) || !isCanonicalPwaUuid(ensembleId)) {
    return unavailable();
  }

  try {
    const organizationContext = await getOrganizationRouteContext(organizationId);
    const result = await loadConcertMode(
      organizationContext,
      concertId,
      ensembleId,
    );
    if (!result || result.kind !== "ready") return unavailable();
    if (
      result.model.ensemble.id !== ensembleId ||
      result.model.organizationId !== organizationContext.organizationId
    ) {
      return unavailable();
    }

    return NextResponse.json(
      { programFingerprint: result.model.programFingerprint },
      { headers: noStoreHeaders },
    );
  } catch (error) {
    if (error instanceof OrganizationRouteContextError) return unavailable();
    return NextResponse.json(
      { error: "offline_concert_authorization_failed" },
      { headers: noStoreHeaders, status: 500 },
    );
  }
}

function unavailable() {
  return NextResponse.json(
    { error: "offline_concert_authorization_unavailable" },
    { headers: noStoreHeaders, status: 404 },
  );
}

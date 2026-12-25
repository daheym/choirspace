import { NextResponse } from "next/server";
import { loadAuthorizedOfflinePiecePackage } from "@/lib/offline/package-server";
import { isCanonicalPwaUuid } from "@/lib/pwa";
import {
  EnsembleRouteContextError,
  getEnsembleRouteContext,
} from "@/lib/access/ensemble-route-context";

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
      ensembleId: string;
      organizationId: string;
      pieceId: string;
    }>;
  },
) {
  const { ensembleId, organizationId, pieceId } = await params;
  if (!isCanonicalPwaUuid(pieceId)) return unavailable();

  try {
    const routeContext = await getEnsembleRouteContext(
      organizationId,
      ensembleId,
    );
    const result = await loadAuthorizedOfflinePiecePackage(
      {
        ensembleId: routeContext.ensembleId,
        memberVoiceGroupId:
          routeContext.ensembleMembership?.voiceGroupId ?? null,
        supabase: routeContext.organizationContext.supabase,
        choirContext: routeContext.organizationContext.choirContext,
      },
      pieceId,
    );
    if (!result) return unavailable();
    return NextResponse.json({
      ...result.manifest,
      authorizedAssetRevisions: Object.fromEntries(
        result.availableAssets.map(({ assetId, remoteFingerprint }) => [assetId, remoteFingerprint]),
      ),
    }, { headers: noStoreHeaders });
  } catch (error) {
    if (error instanceof EnsembleRouteContextError) return unavailable();
    return NextResponse.json(
      { error: "offline_package_failed" },
      { headers: noStoreHeaders, status: 500 },
    );
  }
}

function unavailable() {
  return NextResponse.json(
    { error: "offline_package_unavailable" },
    { headers: noStoreHeaders, status: 404 },
  );
}

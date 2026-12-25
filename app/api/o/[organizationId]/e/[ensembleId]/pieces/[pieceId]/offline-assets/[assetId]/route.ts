import { NextResponse } from "next/server";
import { withSignedUrls } from "@/lib/files";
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
      assetId: string;
      ensembleId: string;
      organizationId: string;
      pieceId: string;
    }>;
  },
) {
  const { assetId, ensembleId, organizationId, pieceId } = await params;
  if (!isCanonicalPwaUuid(pieceId) || !isCanonicalPwaUuid(assetId)) {
    return unavailable();
  }

  try {
    const routeContext = await getEnsembleRouteContext(
      organizationId,
      ensembleId,
    );
    const choirContext = routeContext.organizationContext.choirContext;
    const result = await loadAuthorizedOfflinePiecePackage(
      {
        ensembleId: routeContext.ensembleId,
        memberVoiceGroupId:
          routeContext.ensembleMembership?.voiceGroupId ?? null,
        supabase: routeContext.organizationContext.supabase,
        choirContext,
      },
      pieceId,
    );
    const descriptor = result?.availableAssets.find(
      (asset) => asset.assetId === assetId,
    );
    const file = result?.filesById.get(assetId);
    if (!descriptor || !file) return unavailable();

    const [signed] = await withSignedUrls(
      routeContext.organizationContext.supabase,
      [file],
      choirContext,
    );
    if (!signed?.signedUrl) return unavailable();
    return NextResponse.json(
      { signedUrl: signed.signedUrl, remoteFingerprint: descriptor.remoteFingerprint },
      { headers: noStoreHeaders },
    );
  } catch (error) {
    if (error instanceof EnsembleRouteContextError) return unavailable();
    return NextResponse.json(
      { error: "offline_asset_url_failed" },
      { headers: noStoreHeaders, status: 500 },
    );
  }
}

function unavailable() {
  return NextResponse.json(
    { error: "offline_asset_unavailable" },
    { headers: noStoreHeaders, status: 404 },
  );
}

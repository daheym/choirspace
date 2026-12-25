import { NextResponse } from "next/server";
import { readBoundedText } from "@/lib/bounded-text";
import { withSignedUrls } from "@/lib/files";
import { isOfflineAssetBatch } from "@/lib/offline/asset-batch";
import { loadAuthorizedOfflinePiecePackage } from "@/lib/offline/package-server";
import { isCanonicalPwaUuid } from "@/lib/pwa";
import { PrivateStorageReadCorrelationError } from "@/lib/supabase/private-storage-read";
import {
  EnsembleRouteContextError,
  getEnsembleRouteContext,
} from "@/lib/access/ensemble-route-context";

const headers = { "Cache-Control": "private, no-store, max-age=0, must-revalidate", Vary: "Cookie" };

function unavailable(status = 404) {
  return NextResponse.json({ error: "offline_asset_unavailable" }, { headers, status });
}

export async function POST(request: Request, { params }: {
  params: Promise<{ organizationId: string; ensembleId: string; pieceId: string }>;
}) {
  const url = new URL(request.url);
  const host = request.headers.get("host") ?? url.host;
  const protocol = request.headers.get("x-forwarded-proto") ?? url.protocol.slice(0, -1);
  if (request.headers.get("origin") !== `${protocol}://${host}`) return unavailable(403);
  const { organizationId, ensembleId, pieceId } = await params;
  if (!isCanonicalPwaUuid(pieceId) ||
      request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") {
    return unavailable(400);
  }
  let batch: unknown;
  try {
    batch = JSON.parse(await readBoundedText(request, 4096));
  } catch {
    return unavailable(400);
  }
  if (!isOfflineAssetBatch(batch)) return unavailable(400);

  try {
    const context = await getEnsembleRouteContext(organizationId, ensembleId);
    const { supabase, choirContext } = context.organizationContext;
    if (choirContext.userId !== batch.userId || choirContext.membershipId !== batch.membershipId ||
        choirContext.role === "guest") return unavailable();
    const result = await loadAuthorizedOfflinePiecePackage({
      ensembleId: context.ensembleId,
      memberVoiceGroupId: context.ensembleMembership?.voiceGroupId ?? null,
      supabase,
      choirContext,
    }, pieceId);
    if (!result) return unavailable();

    // Resolve every target from the same authorized read. Never sign a
    // client-supplied path or return a partial set after a revision change.
    const files = [];
    for (const { assetId, remoteFingerprint } of batch.assets) {
      const descriptor = result.availableAssets.find((asset) => asset.assetId === assetId);
      const file = result.filesById.get(assetId);
      if (!file || file.piece_id !== pieceId || descriptor?.remoteFingerprint !== remoteFingerprint) {
        return unavailable();
      }
      files.push(file);
    }
    const signed = await withSignedUrls(supabase, files, choirContext);
    if (signed.length !== files.length || signed.some((item) => !item.signedUrl)) return unavailable();
    const assets = signed.map(({ id, signedUrl }, index) => ({
      assetId: id, remoteFingerprint: batch.assets[index].remoteFingerprint, signedUrl,
    }));
    return NextResponse.json({ assets }, { headers });
  } catch (error) {
    if (error instanceof EnsembleRouteContextError || error instanceof PrivateStorageReadCorrelationError) {
      return unavailable();
    }
    return unavailable(500);
  }
}

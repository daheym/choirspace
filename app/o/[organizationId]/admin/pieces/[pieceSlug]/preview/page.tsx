import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import {
  PieceMemberPreview,
  type PiecePlaybackFilter,
} from "@/components/PieceMemberPreview";
import { buildOrganizationScopedPath } from "@/lib/access/organization-route";
import { getAdminRouteContextOrNotFound } from "../../../_route-context";

/**
 * Shows an administrator the piece exactly as a member sees it.
 *
 * The piece is looked up without the member visibility filter on purpose, so an
 * administrator can preview a piece before publishing it. Organization scoping
 * still applies.
 */
export default async function AdminPiecePreviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ organizationId: string; pieceSlug: string }>;
  searchParams: Promise<{ playbacks?: string }>;
}) {
  const [{ organizationId, pieceSlug }, { playbacks }, adminT] =
    await Promise.all([params, searchParams, getTranslations("admin")]);
  const context = await getAdminRouteContextOrNotFound(organizationId);
  const [{ data: piece }, { data: ensemblePiece }] = await Promise.all([
    context.supabase
      .from("pieces")
      .select("*")
      .eq("slug", pieceSlug)
      .maybeSingle(),
    context.supabase
      .from("ensemble_pieces")
      .select("ensemble_id, pieces!inner(slug)")
      .eq("pieces.slug", pieceSlug)
      .eq("status", "active")
      .order("sort_order", { ascending: true })
      .order("ensemble_id", { ascending: true })
      .limit(1)
      .maybeSingle(),
  ]);

  if (
    !piece ||
    !ensemblePiece
  ) {
    notFound();
  }

  const piecePath = buildOrganizationScopedPath(context.organizationId, [
    "admin",
    "pieces",
    piece.slug,
  ]);

  return (
    <PieceMemberPreview
      enablePersonalPdfAnnotations
      activePlaybackFilter={playbackFilter(playbacks)}
      backHref={piecePath}
      backLabel={adminT("backToPieceAdmin")}
      context={{
        ensembleId: ensemblePiece.ensemble_id,
        memberVoiceGroupId: null,
        supabase: context.supabase,
        choirContext: context.choirContext,
      }}
      piece={piece}
      previewBasePath={`${piecePath}/preview`}
    />
  );
}

function playbackFilter(playbacks: string | undefined): PiecePlaybackFilter {
  return playbacks === "all" ? "all" : "my";
}

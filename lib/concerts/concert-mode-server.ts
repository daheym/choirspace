import "server-only";

import { createHash } from "node:crypto";
import { listAccessibleActiveEnsembles } from "@/lib/ensemble/accessible-ensembles";
import {
  buildAuthorizedOfflinePiecePackage,
} from "@/lib/offline/package-server";
import type { OfflinePackageAssetDescriptor } from "@/lib/offline/types";
import type { PdfAnnotation } from "@/lib/pdf-annotations/model";
import {
  loadPieceMemberData,
  loadVisiblePieceById,
  type PieceFileWithAudience,
  type PiecesReadContext,
} from "@/lib/pieces/read-model";
import { loadPublishedConcertDetailById } from "@/lib/concerts/read-model";
import { stableConcertProgramSource } from "@/lib/concerts/program";
import { getEnsembleRouteContext } from "@/lib/access/ensemble-route-context";
import type { OrganizationRouteContext } from "@/lib/access/organization-route-context";
import { audienceVoiceGroupIds } from "@/lib/voice-groups";

export type ConcertScoreKind = "musicxml" | "pdf";

export type ConcertScoreCandidate = Readonly<{
  canEditSharedAnnotations?: boolean;
  annotations: readonly PdfAnnotation[];
  descriptor: OfflinePackageAssetDescriptor;
  fileId: string;
  kind: ConcertScoreKind;
  pieceId: string;
  title: string;
}>;

export type ConcertModePiece = Readonly<{
  candidates: readonly ConcertScoreCandidate[];
  composer: string | null;
  pieceId: string;
  resolvedCandidateId: string | null;
  scoreIssue: "ambiguous" | "missing" | null;
  slug: string;
  title: string;
}>;

export type ConcertModeProgramItem = Readonly<{
  id: string;
  isEncore: boolean;
  itemType: "break" | "piece" | "song";
  piece: ConcertModePiece | null;
  sortOrder: number;
  title: string;
}>;

export type ConcertModeModel = Readonly<{
  concert: Readonly<{ id: string; title: string }>;
  ensemble: Readonly<{ id: string; name: string }>;
  generatedAt: string;
  membershipId: string;
  organizationId: string;
  program: readonly ConcertModeProgramItem[];
  programFingerprint: string;
  userId: string;
}>;

export type ConcertModeLoadResult =
  | Readonly<{
      kind: "choose_ensemble";
      concert: Readonly<{ id: string; title: string }>;
      ensembles: readonly Readonly<{ id: string; name: string }>[];
    }>
  | Readonly<{ kind: "ready"; model: ConcertModeModel }>
  | null;

export async function loadConcertMode(
  context: OrganizationRouteContext,
  concertId: string,
  requestedEnsembleId?: string,
): Promise<ConcertModeLoadResult> {
  const detail = await loadPublishedConcertDetailById(context, concertId);
  if (!detail || detail.program.every((item) => item.item_type !== "piece")) {
    return null;
  }

  if (
    context.choirContext.role === "guest" &&
    (!context.choirContext.guestCanViewSheetMusic ||
      !detail.program.some((item) => item.item_type === "piece" && item.pieces !== null))
  ) {
    return null;
  }

  const [accessible, linksResult] = await Promise.all([
    listAccessibleActiveEnsembles(context),
    context.supabase
      .from("project_ensembles")
      .select("ensemble_id")
      .eq("project_id", detail.concert.id),
  ]);
  if (linksResult.error) return null;
  const linkedIds = new Set(
    (linksResult.data ?? []).map((link) => link.ensemble_id),
  );
  const ensembles = accessible
    .filter((ensemble) => linkedIds.has(ensemble.id))
    .map((ensemble) => ({ id: ensemble.id, name: ensemble.name }));
  if (ensembles.length === 0) return null;

  const ensemble = requestedEnsembleId
    ? ensembles.find((candidate) => candidate.id === requestedEnsembleId)
    : ensembles.length === 1
      ? ensembles[0]
      : null;
  if (!ensemble) {
    return {
      concert: { id: detail.concert.id, title: detail.concert.title },
      ensembles,
      kind: "choose_ensemble",
    };
  }

  const ensembleContext = await getEnsembleRouteContext(
    context.organizationId,
    ensemble.id,
  );
  const piecesContext: PiecesReadContext = {
    ensembleId: ensemble.id,
    memberVoiceGroupId: ensembleContext.ensembleMembership?.voiceGroupId ?? null,
    supabase: context.supabase,
    choirContext: context.choirContext,
  };
  const pieceIds = Array.from(new Set(
    detail.program.flatMap((item) => item.piece_id ? [item.piece_id] : []),
  ));
  const unresolvedSizes = await Promise.all(
    pieceIds.map((pieceId) => loadConcertPiece(piecesContext, pieceId)),
  );
  const candidateIds = unresolvedSizes.flatMap((piece) =>
    piece?.candidates.map((candidate) => candidate.fileId) ?? []
  );
  const { data: sizeRows } = candidateIds.length > 0
    ? await context.supabase.rpc("get_authorized_piece_file_sizes", {
        target_piece_file_ids: candidateIds,
      })
    : { data: [] };
  const sizeByFileId = new Map(
    (sizeRows ?? []).map((row) => [row.piece_file_id, Number(row.size_bytes)]),
  );
  const resolvedPieces: Array<ConcertModePiece | null> = unresolvedSizes.map(
    (piece): ConcertModePiece | null => piece
    ? {
        ...piece,
        candidates: piece.candidates.map((candidate) => ({
          ...candidate,
          descriptor: {
            ...candidate.descriptor,
            expectedSize: sizeByFileId.get(candidate.fileId) ?? null,
          },
        })),
      }
    : null,
  );
  const pieceById = new Map(
    resolvedPieces.filter((piece): piece is ConcertModePiece => Boolean(piece))
      .map((piece) => [piece.pieceId, piece]),
  );
  const program = detail.program.map((item): ConcertModeProgramItem => {
    if (item.item_type !== "piece") {
      return {
        id: item.id,
        isEncore: false,
        itemType: item.item_type === "song" ? "song" : "break",
        piece: null,
        sortOrder: item.sort_order,
        title: item.title ?? "",
      };
    }
    const fallback = item.pieces;
    const piece = item.piece_id ? pieceById.get(item.piece_id) ?? null : null;
    return {
      id: item.id,
      isEncore: item.is_encore,
      itemType: "piece",
      piece,
      sortOrder: item.sort_order,
      title: piece?.title ?? fallback?.title ?? "",
    };
  });
  const fingerprint = createHash("sha256")
    .update("choirspace-concert-program-v1\0")
    .update(stableConcertProgramSource(detail.program))
    .update("\0")
    .update(ensemble.id)
    .update("\0")
    .update(JSON.stringify(program.map((item) =>
      item.piece?.candidates.map((candidate) => [
        candidate.fileId,
        candidate.kind,
        candidate.descriptor.remoteFingerprint,
      ]) ?? []
    )))
    .digest("hex");

  return {
    kind: "ready",
    model: {
      concert: { id: detail.concert.id, title: detail.concert.title },
      ensemble,
      generatedAt: new Date().toISOString(),
      membershipId: context.choirContext.membershipId,
      organizationId: context.organizationId,
      program,
      programFingerprint: `sha256:${fingerprint}`,
      userId: context.choirContext.userId,
    },
  };
}

async function loadConcertPiece(
  context: PiecesReadContext,
  pieceId: string,
): Promise<ConcertModePiece | null> {
  const piece = await loadVisiblePieceById(context, pieceId);
  if (!piece) return null;
  const data = await loadPieceMemberData(context, piece, {
    includeAssetUrls: false,
    includeRecordingUrls: false,
  });
  if (!data) return null;
  const offlinePackage = await buildAuthorizedOfflinePiecePackage(
    context,
    piece,
    data,
  );
  const descriptorById = new Map(
    offlinePackage.availableAssets.map((asset) => [asset.assetId, asset]),
  );
  const scoreFiles = (data.signedFiles as PieceFileWithAudience[])
    .filter((file) =>
      file.file_type === "pdf" ||
      (file.file_type === "musicxml" && file.is_sheet_music)
    );
  const bestRank = scoreFiles.reduce(
    (rank, file) => Math.min(rank, scoreRelevance(file, context.memberVoiceGroupId)),
    Number.POSITIVE_INFINITY,
  );
  const candidates = scoreFiles
    .filter((file) => scoreRelevance(file, context.memberVoiceGroupId) === bestRank)
    .flatMap((file): ConcertScoreCandidate[] => {
      const descriptor = descriptorById.get(file.id);
      if (!descriptor) return [];
      return [{
        canEditSharedAnnotations: offlinePackage.manifest.canEditSharedAnnotations,
        annotations: file.file_type === "pdf"
          ? (offlinePackage.manifest.annotations ?? []).filter(
              (annotation) => annotation.pieceFileId === file.id,
            )
          : [],
        descriptor,
        fileId: file.id,
        kind: file.file_type as ConcertScoreKind,
        pieceId: piece.id,
        title: file.title,
      }];
    })
    .sort(
      (a, b) => a.title.localeCompare(b.title) || a.fileId.localeCompare(b.fileId),
    );

  return {
    candidates,
    composer: piece.composer,
    pieceId: piece.id,
    resolvedCandidateId: candidates.length === 1 ? candidates[0].fileId : null,
    scoreIssue: candidates.length === 0
      ? "missing"
      : candidates.length > 1
        ? "ambiguous"
        : null,
    slug: piece.slug,
    title: piece.title,
  };
}

function scoreRelevance(
  file: PieceFileWithAudience,
  memberVoiceGroupId: string | null,
) {
  if (file.audience_scope !== "selected") return 1;
  return memberVoiceGroupId &&
      audienceVoiceGroupIds(file).includes(memberVoiceGroupId)
    ? 0
    : 2;
}

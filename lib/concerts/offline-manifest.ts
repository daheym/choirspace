import type { ConcertModeModel } from "@/lib/concerts/concert-mode-server";
import type { OfflineConcertPackageManifest } from "@/lib/offline/types";

export function buildOfflineConcertManifest(
  model: ConcertModeModel,
  scoreChoices: Readonly<Record<string, string>>,
): OfflineConcertPackageManifest {
  const program = model.program.map((item) => {
    const piece = item.piece;
    const selected = piece
      ? piece.candidates.find(
          (candidate) => scoreChoices[piece.pieceId] === candidate.fileId,
        ) ?? null
      : null;
    return {
      id: item.id,
      isEncore: item.isEncore,
      itemType: item.itemType,
      piece: piece
        ? {
            composer: piece.composer,
            id: piece.pieceId,
            slug: piece.slug,
            title: piece.title,
          }
        : null,
      score: selected,
      sortOrder: item.sortOrder,
      title: item.title,
    } as const;
  });
  const assets = Array.from(
    new Map(
      program.flatMap((item) => item.score
        ? [[item.score.fileId, item.score.descriptor] as const]
        : []
      ),
    ).values(),
  );
  return {
    assets,
    concert: model.concert,
    ensemble: model.ensemble,
    generatedAt: model.generatedAt,
    membershipId: model.membershipId,
    organizationId: model.organizationId,
    packageVersion: 1,
    program,
    programFingerprint: model.programFingerprint,
    userId: model.userId,
  };
}

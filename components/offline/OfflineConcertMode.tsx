"use client";

import { ConcertModeShell } from "@/components/concerts/ConcertModeShell";
import type { ConcertModeModel } from "@/lib/concerts/concert-mode-server";
import type { OfflineConcertPackageManifest } from "@/lib/offline/types";

export function OfflineConcertMode({
  manifest,
}: Readonly<{ manifest: OfflineConcertPackageManifest }>) {
  const model: ConcertModeModel = {
    concert: manifest.concert,
    ensemble: manifest.ensemble,
    generatedAt: manifest.generatedAt,
    membershipId: manifest.membershipId,
    organizationId: manifest.organizationId,
    program: manifest.program.map((item) => ({
      id: item.id,
      isEncore: item.isEncore ?? false,
      itemType: item.itemType,
      piece: item.piece
        ? {
            candidates: item.score ? [item.score] : [],
            composer: item.piece.composer,
            pieceId: item.piece.id,
            resolvedCandidateId: item.score?.fileId ?? null,
            scoreIssue: item.score ? null : "missing",
            slug: item.piece.slug,
            title: item.piece.title,
          }
        : null,
      sortOrder: item.sortOrder,
      title: item.title,
    })),
    programFingerprint: manifest.programFingerprint,
    userId: manifest.userId,
  };
  return <ConcertModeShell offlineExit exitHref={`/o/${manifest.organizationId}/concerts`} model={model} />;
}

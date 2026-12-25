import type { Piece } from "@/types/database";

type PieceSummary = Pick<Piece, "category" | "composer" | "id" | "status" | "title">;
export type LearningLink = {
  id: string;
  ensemble_id: string;
  pieces: PieceSummary;
};

// Only compact metadata crosses the snapshot boundary. Never return a prefix
// when a page fails, a row disappears or the response would be too large.
const metadataBudget = 2 * 1024 * 1024;
const pageSize = 100;

export async function collectLearningPieces(
  load: (after: string | null, limit: number) => Promise<{
    data: LearningLink[] | null;
    count: number | null;
    error: unknown;
  }>,
) {
  const pieces = new Map<string, { piece: PieceSummary; ensembles: Set<string> }>();
  let cursor: string | null = null;
  let remaining: number | undefined;
  let bytes = 0;
  const encoder = new TextEncoder();
  do {
    const { data, count, error } = await load(cursor, pageSize);
    if (error || !data || count === null || (remaining !== undefined && count !== remaining) ||
        data.length !== Math.min(pageSize, count)) {
      throw new Error("Incomplete Learning repertoire");
    }
    bytes += encoder.encode(JSON.stringify(data)).byteLength;
    if (bytes > metadataBudget) throw new Error("Offline selection metadata too large");
    for (const link of data) {
      if (!link.id || (cursor && link.id <= cursor) || !link.ensemble_id ||
          link.pieces?.status !== "in_progress") {
        throw new Error("Invalid Learning repertoire page");
      }
      cursor = link.id;
      const item = pieces.get(link.pieces.id) ?? { piece: link.pieces, ensembles: new Set<string>() };
      item.ensembles.add(link.ensemble_id);
      pieces.set(link.pieces.id, item);
    }
    remaining = count - data.length;
  } while (remaining > 0);

  return Array.from(pieces.values(), ({ piece, ensembles }) => ({
    ...piece,
    ensemble_pieces: Array.from(ensembles, ensemble_id => ({ ensemble_id, status: "active" as const })),
  })).sort((a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
}

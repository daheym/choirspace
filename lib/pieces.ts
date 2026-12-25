export const PIECE_CATEGORIES = ["Canons", "Popular Songs", "Traditionals"] as const;
export const PIECE_STATUSES = ["in_progress", "ready", "archived"] as const;
export const CURRENT_PIECE_STATUSES = ["in_progress", "ready"] as const;
export const PIECE_LIST_VIEWS = ["recent", "category", "all"] as const;

export type PieceCategory = (typeof PIECE_CATEGORIES)[number];
export type PieceStatus = (typeof PIECE_STATUSES)[number];
export type PieceListView = (typeof PIECE_LIST_VIEWS)[number];

export function isPieceCategory(value: string): value is PieceCategory {
  return PIECE_CATEGORIES.includes(value as PieceCategory);
}

export function isPieceStatus(value: string): value is PieceStatus {
  return PIECE_STATUSES.includes(value as PieceStatus);
}

export function isCurrentPieceStatus(status?: string | null) {
  return status === "in_progress" || status === "ready";
}

// A published historical piece remains readable through an active link.
// Repertoire status alone must never reactivate a withdrawn association.
export function isMemberPieceAvailableInEnsemble(
  pieceStatus: string | null | undefined,
  associationStatuses: readonly (string | null | undefined)[],
) {
  return isPieceStatus(pieceStatus ?? "") && associationStatuses.includes("active");
}

export function isPieceListView(value: string | null | undefined): value is PieceListView {
  return PIECE_LIST_VIEWS.includes(value as PieceListView);
}

export function pieceListView(value: string | null | undefined): PieceListView {
  return isPieceListView(value) ? value : "recent";
}

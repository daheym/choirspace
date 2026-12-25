export function initialConcertProgramIndex(
  items: readonly Readonly<{ itemType: "break" | "piece" | "song" }>[],
) {
  const firstPiece = items.findIndex((item) => item.itemType === "piece");
  return firstPiece < 0 ? 0 : firstPiece;
}

export function adjacentConcertProgramIndex(
  current: number,
  direction: -1 | 1,
  itemCount: number,
) {
  if (itemCount <= 0) return 0;
  return Math.max(0, Math.min(itemCount - 1, current + direction));
}

export function concertPdfTurn(
  currentPage: number,
  totalPages: number,
  direction: -1 | 1,
): Readonly<
  | { kind: "page"; pageNumber: number }
  | { kind: "program"; direction: -1 | 1 }
> {
  const pageNumber = currentPage + direction;
  return pageNumber >= 1 && pageNumber <= totalPages
    ? { kind: "page", pageNumber }
    : { direction, kind: "program" };
}

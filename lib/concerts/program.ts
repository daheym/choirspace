import type { ConcertProgramItem, Piece } from "@/types/database";

export const concertProgramItemTypes = ["piece", "break", "song"] as const;
export type ConcertProgramItemType = (typeof concertProgramItemTypes)[number];

export type ConcertProgramItemDraft = Readonly<{
  id: string;
  isEncore: boolean;
  itemType: ConcertProgramItemType;
  pieceId: string | null;
  title: string | null;
}>;

export type ConcertProgramItemWithPiece = ConcertProgramItem & Readonly<{
  pieces: Pick<Piece, "composer" | "id" | "slug" | "title"> | null;
}>;

export type ConcertSetlistItem = Pick<
  ConcertProgramItem,
  "id" | "is_encore" | "item_type" | "title"
> & Readonly<{ pieces: Pick<Piece, "slug" | "title"> | null }>;

const canonicalUuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const maximumProgramItems = 500;
const maximumFreeTextTitleLength = 120;

export function draftFromProgramItem(
  item: Pick<
    ConcertProgramItem,
    "id" | "is_encore" | "item_type" | "piece_id" | "title"
  >,
): ConcertProgramItemDraft {
  if (item.item_type === "piece" && item.piece_id) {
    return {
      id: item.id,
      isEncore: item.is_encore,
      itemType: "piece",
      pieceId: item.piece_id,
      title: null,
    };
  }
  return {
    id: item.id,
    isEncore: false,
    itemType: item.item_type === "song" ? "song" : "break",
    pieceId: null,
    title: item.title,
  };
}

export function parseConcertProgramFormValue(
  value: FormDataEntryValue | null,
): ConcertProgramItemDraft[] {
  if (typeof value !== "string") {
    throw new TypeError("Concert program is missing.");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new TypeError("Concert program is invalid.");
  }

  if (!Array.isArray(parsed) || parsed.length > maximumProgramItems) {
    throw new TypeError("Concert program is invalid.");
  }

  const itemIds = new Set<string>();
  return parsed.map((candidate) => {
    if (!isRecord(candidate) || !canonicalUuidPattern.test(String(candidate.id))) {
      throw new TypeError("Concert program item identity is invalid.");
    }
    const id = String(candidate.id);
    if (itemIds.has(id)) {
      throw new TypeError("Concert program item identity is duplicated.");
    }
    itemIds.add(id);

    const isEncore = candidate.isEncore ?? false;
    if (typeof isEncore !== "boolean" || (isEncore && candidate.itemType !== "piece")) {
      throw new TypeError("Concert encore is invalid.");
    }

    if (candidate.itemType === "piece") {
      if (!canonicalUuidPattern.test(String(candidate.pieceId))) {
        throw new TypeError("Concert Piece is invalid.");
      }
      return {
        id,
        isEncore,
        itemType: "piece",
        pieceId: String(candidate.pieceId),
        title: null,
      };
    }

    const title = typeof candidate.title === "string"
      ? candidate.title.trim()
      : "";
    if (
      (candidate.itemType !== "break" && candidate.itemType !== "song") ||
      !title ||
      title.length > maximumFreeTextTitleLength
    ) {
      throw new TypeError("Concert free-text item is invalid.");
    }
    return { id, isEncore: false, itemType: candidate.itemType, pieceId: null, title };
  });
}

export function concertProgramRpcItems(
  items: readonly ConcertProgramItemDraft[],
) {
  return items.map((item) => ({
    id: item.id,
    is_encore: item.isEncore,
    item_type: item.itemType,
    piece_id: item.pieceId,
    title: item.title,
  }));
}

export function stableConcertProgramSource(
  items: readonly Pick<
    ConcertProgramItem,
    "id" | "is_encore" | "item_type" | "piece_id" | "sort_order" | "title" | "updated_at"
  >[],
) {
  return JSON.stringify(
    [...items]
      .sort(
        (a, b) => a.sort_order - b.sort_order || a.id.localeCompare(b.id),
      )
      .map((item) => [
        item.id,
        item.item_type,
        item.piece_id,
        item.title,
        item.sort_order,
        item.updated_at,
        // Preserve the existing fingerprint for programs without encores.
        ...(item.is_encore ? [true] : []),
      ]),
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

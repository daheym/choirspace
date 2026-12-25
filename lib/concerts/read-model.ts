import "server-only";

import {
  RECORDING_RELATIONS_SELECT,
  type RecordingWithRelations,
  withRecordingSignedUrls,
} from "@/lib/recordings";
import type { OrganizationRouteContext } from "@/lib/access/organization-route-context";
import type { Piece, Project } from "@/types/database";
import type { ConcertProgramItemWithPiece } from "@/lib/concerts/program";

export type ConcertsReadContext = Pick<
  OrganizationRouteContext,
  "supabase" | "choirContext"
>;

type ConcertPieceRow = {
  piece_id: string;
  project_id: string;
  sort_order: number | null;
  pieces: Pick<Piece, "is_visible" | "slug" | "title"> | null;
};

export async function loadPublishedConcerts(
  context: ConcertsReadContext,
  period: "upcoming" | "past",
  now = new Date(),
) {
  const { supabase } = context;
  let query = supabase
    .from("projects")
    .select(
      "*, concert_program_items(id, concert_id, item_type, piece_id, is_encore, title, pieces(id, title, slug))",
    )
    .eq("is_published", true);

  if (period === "past") {
    query = query.lt("starts_at", now.toISOString());
  }
  const { data } = await query
    .order("starts_at", { ascending: period === "upcoming", nullsFirst: false })
    .order("title", { ascending: true })
    .order("sort_order", { referencedTable: "concert_program_items" });

  return (data ?? [])
    .filter(
      (concert) =>
        concert.is_published &&
        (period === "past"
          ? Boolean(concert.starts_at && concert.starts_at < now.toISOString())
          : !concert.starts_at || concert.starts_at >= now.toISOString()),
    )
    .map(({ concert_program_items, ...concert }) => ({
      ...concert,
      program: concert_program_items.filter(
        (item) =>
          item.concert_id === concert.id &&
          (item.item_type === "break" ||
            item.item_type === "song" ||
            (item.item_type === "piece" &&
              item.pieces &&
              item.pieces.id === item.piece_id)),
      ),
    }));
}

export function loadPublishedConcertDetailById(
  context: ConcertsReadContext,
  concertId: string,
) {
  return loadPublishedConcertDetail(context, { id: concertId });
}

export function loadPublishedConcertDetailBySlug(
  context: ConcertsReadContext,
  concertSlug: string,
) {
  return loadPublishedConcertDetail(context, { slug: concertSlug });
}

async function loadPublishedConcertDetail(
  context: ConcertsReadContext,
  selector: { id: string } | { slug: string },
) {
  const { supabase, choirContext } = context;
  let concertQuery = supabase
    .from("projects")
    .select("*")
    .eq("is_published", true);
  concertQuery =
    "id" in selector
      ? concertQuery.eq("id", selector.id)
      : concertQuery.eq("slug", selector.slug);
  const { data } = await concertQuery.maybeSingle();
  const concert = data as Project | null;

  if (
    !concert ||
    !concert.is_published
  ) {
    return null;
  }

  const [programResult, { data: concertPieces }, { data: recordings }] = await Promise.all([
    supabase
      .from("concert_program_items")
      .select("*, pieces(id, composer, title, slug)")
      .eq("concert_id", concert.id)
      .order("sort_order", { ascending: true })
      .order("id", { ascending: true }),
    supabase
      .from("project_pieces")
      .select(
        "*, pieces(id, title, slug, is_visible)",
      )
      .eq("project_id", concert.id)
      .order("sort_order", { ascending: true })
      .order("piece_id", { ascending: true }),
    supabase
      .from("recordings")
      .select(RECORDING_RELATIONS_SELECT)
      .eq("projects.is_published", true)
      .eq("project_id", concert.id)
      .eq("is_published", true)
      .order("recording_date", { ascending: false, nullsFirst: false })
      .order("title", { ascending: true })
      .order("created_at", { ascending: false })
      .order("id", { ascending: true }),
  ]);
  const authorizedConcertPieces = ((concertPieces ?? []) as ConcertPieceRow[])
    .filter(
      (item) =>
        item.project_id === concert.id,
    );
  const authorizedRecordings = ((recordings ?? []) as RecordingWithRelations[])
    .filter(
      (recording) =>
        recording.project_id === concert.id &&
        recording.projects &&
        recording.projects.is_published,
    );
  const signedRecordings = await withRecordingSignedUrls(
    supabase,
    authorizedRecordings,
    choirContext,
  );
  const program = ((programResult.data ?? []) as ConcertProgramItemWithPiece[])
    .filter(
      (item) =>
        item.concert_id === concert.id &&
        (item.item_type === "break" ||
          item.item_type === "song" ||
          (item.item_type === "piece" && item.pieces?.id === item.piece_id)),
    );

  return Object.freeze({
    concert,
    concertPieces: authorizedConcertPieces,
    program: Object.freeze(program),
    recordings: signedRecordings,
  });
}

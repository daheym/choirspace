import { notFound, redirect } from "next/navigation";
import {
  buildLegacyMemberDestination,
  resolveLegacyMemberRouteContext,
} from "@/lib/access/legacy-member-route";
import { buildOrganizationScopedPath } from "@/lib/access/organization-route";

export default async function PieceDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{
    assignment?: string;
    from?: string;
    playbacks?: string;
  }>;
}) {
  const [{ slug }, { assignment, from, playbacks }] = await Promise.all([
    params,
    searchParams,
  ]);
  const legacyQuery = new URLSearchParams();
  if (from === "all" || from === "category" || from === "recent") {
    legacyQuery.set("from", from);
  }
  if (playbacks === "all" || playbacks === "my") {
    legacyQuery.set("playbacks", playbacks);
  }
  if (assignment) legacyQuery.set("assignment", assignment);
  const context = await resolveLegacyMemberRouteContext(
    buildLegacyMemberDestination(
      ["pieces", slug],
      legacyQuery.size > 0 ? legacyQuery : undefined,
    ),
  );
  const { data: piece } = await context.supabase
    .from("pieces")
    .select("id, slug")
    .eq("slug", slug)
    .eq("is_visible", true)
    .maybeSingle();

  if (!piece) {
    notFound();
  }

  if (context.choirContext.role === "guest") {
    if (!context.choirContext.guestCanViewSheetMusic) {
      notFound();
    }

    const { data: publishedLinks } = await context.supabase
      .from("project_pieces")
      .select("project_id, projects!inner(id, is_published)")
      .eq("piece_id", piece.id)
      .eq("projects.is_published", true)
      .limit(1);

    if (!publishedLinks || publishedLinks.length === 0) {
      notFound();
    }
  }

  const query = new URLSearchParams();
  if (from === "all" || from === "category" || from === "recent") {
    query.set("from", from);
  }
  if (playbacks === "all" || playbacks === "my") {
    query.set("playbacks", playbacks);
  }

  if (assignment) {
    if (context.choirContext.role === "guest") {
      notFound();
    }

    const { data: exactAssignment } = await context.supabase
      .from("practice_assignments")
      .select("id, piece_id")
      .eq("id", assignment)
      .eq("piece_id", piece.id)
      .eq("is_active", true)
      .maybeSingle();

    if (
      !exactAssignment ||
      exactAssignment.piece_id !== piece.id
    ) {
      notFound();
    }

    query.set("assignment", exactAssignment.id);
  }

  redirect(
    buildOrganizationScopedPath(
      context.organizationId,
      ["pieces", piece.slug],
      query.size > 0 ? query : undefined,
    ),
  );
}

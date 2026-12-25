import { notFound, redirect } from "next/navigation";
import {
  buildLegacyMemberDestination,
  resolveLegacyMemberRouteContext,
} from "@/lib/access/legacy-member-route";
import { buildOrganizationScopedPath } from "@/lib/access/organization-route";

export default async function PieceFilePreviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; fileId: string }>;
  searchParams: Promise<{ from?: string }>;
}) {
  const [{ slug, fileId }, { from }] = await Promise.all([params, searchParams]);
  const legacyQuery = new URLSearchParams();
  if (from === "all" || from === "category" || from === "recent") {
    legacyQuery.set("from", from);
  }
  const context = await resolveLegacyMemberRouteContext(
    buildLegacyMemberDestination(
      ["pieces", slug, "files", fileId, "preview"],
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

  const { data: file } = await context.supabase
    .from("piece_files")
    .select("id, piece_id, file_type")
    .eq("id", fileId)
    .eq("piece_id", piece.id)
    .maybeSingle();

  if (
    !file ||
    file.piece_id !== piece.id ||
    !["pdf", "musicxml"].includes(file.file_type)
  ) {
    notFound();
  }

  if (context.choirContext.role === "guest") {
    if (
      file.file_type !== "pdf" ||
      !context.choirContext.guestCanViewSheetMusic
    ) {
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

  redirect(
    buildOrganizationScopedPath(
      context.organizationId,
      ["pieces", piece.slug, "files", file.id, "preview"],
      query.size > 0 ? query : undefined,
    ),
  );
}

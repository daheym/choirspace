import { notFound } from "next/navigation";
import { BackLink } from "@/components/BackLink";
import { MeasureMapImportForm } from "@/components/MeasureMapImportForm";
import { T } from "@/components/T";
import { withSignedUrls } from "@/lib/files";
import { buildOrganizationScopedPath } from "@/lib/access/organization-route";
import { getAdminRouteContextOrNotFound } from "../../../_route-context";

export default async function ScopedMeasureMapPage({
  params,
}: {
  params: Promise<{ organizationId: string; pieceSlug: string }>;
}) {
  const { organizationId, pieceSlug } = await params;
  const context = await getAdminRouteContextOrNotFound(organizationId);
  const { supabase } = context;
  const { data: piece } = await supabase
    .from("pieces")
    .select("id, slug, title")
    .eq("slug", pieceSlug)
    .maybeSingle();
  if (!piece) notFound();
  const [{ data: audioFiles }, { data: maps }] = await Promise.all([
    supabase.from("piece_files").select("*").eq("piece_id", piece.id).eq("file_type", "audio").order("sort_order").order("title"),
    supabase.from("measure_time_maps").select("id, audio_file_id, entry_count, has_review_items, is_active, loop_end_trim_ms, reference_bpm, playback_order_string, imported_at").eq("piece_id", piece.id).order("imported_at", { ascending: false }),
  ]);
  const signedAudioFiles = await withSignedUrls(supabase, audioFiles ?? [], context.choirContext);

  return (
    <div className="space-y-6">
      <header>
        <BackLink href={buildOrganizationScopedPath(context.organizationId, ["admin", "pieces", piece.slug])}>
          <T id="admin.backToPieceAdmin" />
        </BackLink>
        <p className="mt-4 text-sm font-semibold uppercase tracking-wide text-teal-700"><T id="admin.pieceAdmin" /></p>
        <h1 className="mt-1 text-2xl font-bold text-slate-950"><T id="admin.measurePlaybackMap" /></h1>
        <p className="mt-1 text-sm text-slate-600">{piece.title}</p>
      </header>
      <MeasureMapImportForm
        apiBasePath={`/api/o/${context.organizationId}/admin`}
        audioFiles={signedAudioFiles}
        existingMaps={maps ?? []}
        pieceId={piece.id}
        pieceTitle={piece.title}
      />
    </div>
  );
}

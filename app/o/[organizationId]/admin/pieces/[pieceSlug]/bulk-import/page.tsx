import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { BackLink } from "@/components/BackLink";
import { BulkPlaybackImportForm } from "@/components/BulkPlaybackImportForm";
import { buildOrganizationScopedPath } from "@/lib/access/organization-route";
import { getAdminRouteContextOrNotFound } from "../../../_route-context";

export default async function BulkPlaybackImportPage({
  params,
}: Readonly<{
  params: Promise<{ organizationId: string; pieceSlug: string }>;
}>) {
  const { organizationId, pieceSlug } = await params;
  const context = await getAdminRouteContextOrNotFound(organizationId);
  const t = await getTranslations("admin.bulkPlayback");
  const { data: piece } = await context.supabase
    .from("pieces")
    .select("id, slug, title")
    .eq("slug", pieceSlug)
    .maybeSingle();
  if (!piece) notFound();

  const [{ data: associations }, { data: maps }, { data: audioFiles }] =
    await Promise.all([
      context.supabase
        .from("ensemble_pieces")
        .select("ensemble_id")
        .eq("piece_id", piece.id)
        .eq("status", "active"),
      context.supabase
        .from("measure_time_maps")
        .select("id, audio_file_id, imported_at")
        .eq("piece_id", piece.id)
        .eq("is_active", true)
        .order("imported_at", { ascending: false }),
      context.supabase
        .from("piece_files")
        .select("id, title")
        .eq("piece_id", piece.id)
        .eq("file_type", "audio"),
    ]);
  const ensembleIds = (associations ?? []).map((association) => association.ensemble_id);
  const mapIds = (maps ?? []).map((map) => map.id);
  const { data: mapEntries } = mapIds.length > 0
    ? await context.supabase
        .from("measure_time_map_entries")
        .select("map_id, end_seconds")
        .in("map_id", mapIds)
    : { data: [] };
  const [{ data: ensembles }, { data: voiceGroups }] = ensembleIds.length > 0
    ? await Promise.all([
        context.supabase
          .from("ensembles")
          .select("id, name")
          .eq("status", "active")
          .in("id", ensembleIds)
          .order("sort_order")
          .order("name"),
        context.supabase
          .from("voice_groups")
          .select("id, ensemble_id, name, short_name")
          .eq("is_active", true)
          .in("ensemble_id", ensembleIds)
          .order("sort_order")
          .order("name"),
      ])
    : [{ data: [] }, { data: [] }];
  const audioTitleById = new Map(
    (audioFiles ?? []).map((file) => [file.id, file.title]),
  );
  const mapEndById = new Map<string, number>();
  for (const entry of mapEntries ?? []) {
    if (entry.end_seconds !== null) {
      mapEndById.set(
        entry.map_id,
        Math.max(mapEndById.get(entry.map_id) ?? 0, entry.end_seconds),
      );
    }
  }
  const backPath = buildOrganizationScopedPath(context.organizationId, [
    "admin",
    "pieces",
    piece.slug,
  ]);

  return (
    <div className="space-y-6">
      <header>
        <BackLink href={`${backPath}?tab=files`}>{t("backToFiles")}</BackLink>
        <p className="mt-4 text-sm font-semibold uppercase tracking-wide text-teal-700">
          {t("eyebrow")}
        </p>
        <h1 className="mt-1 text-2xl font-bold text-slate-950">{t("title")}</h1>
        <p className="mt-1 text-sm text-slate-600">{piece.title}</p>
      </header>
      <section className="rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-4 shadow-[var(--workspace-shadow)] sm:p-6">
        <BulkPlaybackImportForm
          backPath={backPath}
          ensembles={ensembles ?? []}
          measureMaps={(maps ?? []).map((map) => ({
            id: map.id,
            importedAt: map.imported_at,
            audioTitle: audioTitleById.get(map.audio_file_id) ?? null,
            timelineEndSeconds: mapEndById.get(map.id) ?? null,
          }))}
          organizationId={context.organizationId}
          piece={piece}
          voiceGroups={(voiceGroups ?? []).flatMap((group) =>
            group.ensemble_id
              ? [{
                  id: group.id,
                  ensembleId: group.ensemble_id,
                  name: group.name,
                  shortName: group.short_name,
                }]
              : [])}
        />
      </section>
    </div>
  );
}

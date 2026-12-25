import { getTranslations } from "next-intl/server";

import { MeasureMapRecorder } from "./MeasureMapRecorder";

const downloadGroups = [
  {
    key: "sibelius",
    downloads: [
      { key: "instrumentAudio", path: "sibelius-plugins/BatchExportInstrumentAudio.plg" },
      { key: "voicePiano", path: "sibelius-plugins/BatchExportVoiceWithPianoAudio.plg" },
      { key: "sibeliusMap", path: "sibelius-plugins/ExportMeasurePlaybackMap.plg" },
    ],
  },
  {
    key: "musescore",
    downloads: [
      { key: "musescoreMap", path: "musescore-plugins/ChoirspaceExportMeasurePlaybackMap.qml" },
      { key: "musescoreVoices", path: "musescore-plugins/choirspace_export_voices.py" },
    ],
  },
] as const;

export async function ChoirspacePluginDownloads() {
  const t = await getTranslations("admin.plugins");
  return (
    <section aria-label={t("title")} className="space-y-4">
      <MeasureMapRecorder />
      {downloadGroups.map((group) => (
        <section key={group.key} aria-labelledby={`plugin-group-${group.key}`} className="space-y-3">
          <h3 id={`plugin-group-${group.key}`} className="text-base font-semibold text-[var(--workspace-text)]">{t(`groups.${group.key}`)}</h3>
          <div className="grid gap-3 md:grid-cols-2">
            {group.downloads.map(({ key, path }) => (
              <article key={key} className="rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-4">
                <h4 className="font-semibold text-[var(--workspace-text)]">{t(`${key}.title`)}</h4>
                <p className="mt-2 text-sm text-[var(--workspace-text-muted)]">{t(`${key}.description`)}</p>
                <a download href={`/downloads/${path}`} className="mt-3 inline-flex min-h-11 max-w-full items-center break-all rounded-lg border border-[var(--workspace-border)] px-3 py-2 text-sm font-semibold hover:bg-[var(--workspace-surface-muted)]">
                  {t("download", { name: path.split("/").at(-1)! })}
                </a>
                {key === "musescoreMap" && (
                  <div className="mt-2 flex flex-wrap gap-4 text-sm">
                    <a download className="underline" href="/downloads/musescore-plugins/ChoirspaceExportMeasurePlaybackMap.zip">
                      {t("musescoreMap.kit")}
                    </a>
                    <a className="underline" href="/licenses/GPL-3.0.txt">GPL-3.0-only</a>
                  </div>
                )}
              </article>
            ))}
          </div>
        </section>
      ))}
      <p className="text-sm text-[var(--workspace-text-muted)]">{t("installation")}</p>
      <a className="inline-flex min-h-11 items-center text-sm underline" href="/licenses/SOURCES.txt">
        {t("terms")}
      </a>
    </section>
  );
}

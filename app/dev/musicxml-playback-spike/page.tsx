import { notFound } from "next/navigation";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { getTranslations } from "next-intl/server";
import { MusicXmlPlaybackSpike } from "@/components/MusicXmlPlaybackSpike";
import { musicXmlSpikeFixtures } from "@/lib/musicxml-playback-spike/fixtures";

export const dynamic = "force-dynamic";

export default async function MusicXmlPlaybackSpikePage() {
  if (process.env.NODE_ENV === "production") notFound();
  const [t, exporterFixtures] = await Promise.all([
    getTranslations("musicXmlPlaybackSpike"),
    loadExporterFixtures(),
  ]);

  return (
    <main className="mx-auto w-full max-w-7xl space-y-6 px-4 py-8 sm:px-6">
      <header>
        <p className="text-sm font-semibold uppercase tracking-wide text-teal-700">
          {t("developmentOnly")}
        </p>
        <h1 className="mt-1 text-3xl font-bold text-slate-950">{t("title")}</h1>
        <p className="mt-2 max-w-3xl text-slate-600">{t("description")}</p>
      </header>
      <MusicXmlPlaybackSpike fixtures={[...musicXmlSpikeFixtures, ...exporterFixtures]} />
    </main>
  );
}

async function loadExporterFixtures() {
  const definitions = [
    ["sibelius", "Sibelius 7.1.3 — grand staff", "sibelius-grand-staff.xml"],
    ["dorico", "Dorico 4.0.0 — beam groups", "dorico-beams.xml"],
    ["musescore", "MuseScore 4.5.2 — accidentals and ties", "musescore-ties.musicxml"],
    ["finale", "Finale/Dolet — four voices", "finale-four-voices.xml"],
  ] as const;
  return Promise.all(
    definitions.map(async ([id, title, sourceFileName]) => ({
      description: "Publicly distributable real exporter sample used for compatibility QA.",
      id,
      source: await readFile(
        path.join(process.cwd(), "tests", "fixtures", "musicxml-exporters", sourceFileName),
        "utf8",
      ),
      sourceFileName,
      title,
    })),
  );
}

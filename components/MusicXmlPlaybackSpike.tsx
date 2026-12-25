"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { MusicXmlPracticePlayer } from "@/components/MusicXmlPracticePlayer";
import type { MusicXmlSpikeFixture } from "@/lib/musicxml-playback-spike/fixtures";

export function MusicXmlPlaybackSpike({
  fixtures,
}: {
  fixtures: readonly MusicXmlSpikeFixture[];
}) {
  const t = useTranslations("musicXmlPlaybackSpike");
  const fixtureTitles = t.raw("fixtureTitles") as Record<string, string>;
  const fixtureDescriptions = t.raw("fixtures") as Record<string, string>;
  const [fixtureId, setFixtureId] = useState(fixtures[0]?.id ?? "a");
  const [localFile, setLocalFile] = useState<File | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const fixture =
    fixtures.find((candidate) => candidate.id === fixtureId) ?? fixtures[0];

  if (!fixture) return null;

  return (
    <div className="space-y-6">
      <section className="space-y-4 rounded-xl border border-slate-300 bg-white p-4 shadow-sm">
        <label className="block text-sm font-semibold text-slate-800">
          {t("fixture")}
          <select
            className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
            data-testid="musicxml-fixture-select"
            onChange={(event) => {
              setFixtureId(event.target.value);
              setLocalFile(null);
              if (fileInputRef.current) fileInputRef.current.value = "";
            }}
            value={fixture.id}
          >
            {fixtures.map((candidate) => (
              <option key={candidate.id} value={candidate.id}>
                {candidate.title ?? fixtureTitles[candidate.id] ?? candidate.id}
              </option>
            ))}
          </select>
        </label>
        <p className="text-sm text-slate-600">
          {localFile
            ? t("localFileSelected", { name: localFile.name })
            : fixture.description ??
              (fixture.descriptionKey
                ? fixtureDescriptions[fixture.descriptionKey]
                : "")}
        </p>
        <div className="rounded-lg border border-dashed border-teal-300 bg-teal-50/60 p-3">
          <label className="block text-sm font-semibold text-slate-900">
            {t("localFile")}
            <input
              accept=".musicxml,.xml,.mxl,application/vnd.recordare.musicxml+xml,application/vnd.recordare.musicxml,text/xml,application/xml"
              className="mt-2 block w-full text-sm text-slate-700 file:mr-3 file:rounded-lg file:border-0 file:bg-teal-700 file:px-3 file:py-2 file:font-semibold file:text-white hover:file:bg-teal-800"
              data-testid="musicxml-local-file-input"
              onChange={(event) =>
                setLocalFile(event.currentTarget.files?.[0] ?? null)
              }
              ref={fileInputRef}
              type="file"
            />
          </label>
          <p className="mt-2 text-xs leading-5 text-slate-600">
            {t("localFileHelp")}
          </p>
        </div>
      </section>
      {localFile ? (
        <LocalFilePlayer file={localFile} key={localFileIdentity(localFile)} />
      ) : (
        <FixturePlayer
          fixture={fixture}
          key={fixture.id}
          title={fixture.title ?? fixtureTitles[fixture.id] ?? fixture.id}
        />
      )}
    </div>
  );
}

function LocalFilePlayer({ file }: { file: File }) {
  const [sourceUrl, setSourceUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const url = URL.createObjectURL(file);
    queueMicrotask(() => {
      if (active) setSourceUrl(url);
    });
    return () => {
      active = false;
      URL.revokeObjectURL(url);
    };
  }, [file]);

  if (!sourceUrl) return null;

  const identity = localFileIdentity(file);
  return (
    <MusicXmlPracticePlayer
      scoreFollowingEnabled
      sourceFileId={`local-${identity}`}
      sourceFileName={file.name}
      sourceRevision={`${file.lastModified}`}
      src={sourceUrl}
      title={file.name}
    />
  );
}

function localFileIdentity(file: File) {
  return `${file.name}-${file.size}-${file.lastModified}`;
}

function FixturePlayer({
  fixture,
  title,
}: {
  fixture: MusicXmlSpikeFixture;
  title: string;
}) {
  const [sourceUrl, setSourceUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const url = URL.createObjectURL(
      new Blob([fixture.source], {
        type: "application/vnd.recordare.musicxml+xml",
      }),
    );
    queueMicrotask(() => {
      if (active) setSourceUrl(url);
    });
    return () => {
      active = false;
      URL.revokeObjectURL(url);
    };
  }, [fixture.source]);

  if (!sourceUrl) return null;

  return (
    <MusicXmlPracticePlayer
      scoreFollowingEnabled
      sourceFileId={`fixture-${fixture.id}`}
      sourceFileName={fixture.sourceFileName ?? `${fixture.id}.musicxml`}
      sourceRevision="fixture-v1"
      src={sourceUrl}
      title={title}
    />
  );
}

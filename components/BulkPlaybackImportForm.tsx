"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { importScopedBulkPlaybackSetAction } from "@/lib/actions/scoped-admin-mutations";
import {
  normalizePlaybackFilename,
  suggestPlaybackTrackRole,
  suggestVoiceGroup,
  validateMixerDurations,
  type PlaybackImportMode,
  type PlaybackTrackRole,
} from "@/lib/playback-import";
import {
  cleanupBulkPlaybackUploads,
  completeBulkPlaybackUploads,
  reserveAndUploadBulkPlaybackFile,
  validateBulkPlaybackAudioFile,
  type ReservedBulkPlaybackUpload,
} from "@/lib/playback-import-upload-client";
import { parseMeasureMapCsv } from "@/lib/measure-maps";

type EnsembleOption = Readonly<{ id: string; name: string }>;
type VoiceGroupOption = Readonly<{
  id: string;
  ensembleId: string;
  name: string;
  shortName: string | null;
}>;
type MeasureMapOption = Readonly<{
  id: string;
  importedAt: string;
  audioTitle: string | null;
  timelineEndSeconds: number | null;
}>;

type EditableTrack = Readonly<{
  key: string;
  file: File;
  durationSeconds: number | null;
  durationError: boolean;
  role: PlaybackTrackRole;
  voiceGroupId: string;
  title: string;
  inferred: boolean;
}>;

type ImportResult = Readonly<{
  playbackSetId: string;
  measureMapId: string | null;
  trackLabels: string[];
  mode: PlaybackImportMode;
  hasAccompaniment: boolean;
}>;

const inputClass =
  "mt-2 min-h-12 w-full rounded-lg border border-[var(--workspace-border-strong)] bg-[var(--workspace-surface)] px-3 text-base outline-none focus:border-[var(--workspace-focus)]";

export function BulkPlaybackImportForm({
  organizationId,
  piece,
  backPath,
  ensembles,
  voiceGroups,
  measureMaps,
}: Readonly<{
  organizationId: string;
  piece: { id: string; slug: string; title: string };
  backPath: string;
  ensembles: EnsembleOption[];
  voiceGroups: VoiceGroupOption[];
  measureMaps: MeasureMapOption[];
}>) {
  const t = useTranslations("admin.bulkPlayback");
  const router = useRouter();
  const [step, setStep] = useState(1);
  const [mode, setMode] = useState<PlaybackImportMode>("traditional");
  const [ensembleId, setEnsembleId] = useState(ensembles[0]?.id ?? "");
  const [name, setName] = useState(piece.title);
  const [tracks, setTracks] = useState<EditableTrack[]>([]);
  const [mapChoice, setMapChoice] = useState<"none" | "existing" | "upload">("none");
  const [existingMapId, setExistingMapId] = useState("");
  const [measureMapFileName, setMeasureMapFileName] = useState("");
  const [measureMapCsv, setMeasureMapCsv] = useState("");
  const [noteperformerPlayback, setNoteperformerPlayback] = useState(true);
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());

  const availableVoiceGroups = useMemo(
    () => voiceGroups.filter((group) => group.ensembleId === ensembleId),
    [ensembleId, voiceGroups],
  );
  const durationValidation = validateMixerDurations(
    tracks.map((track) => track.durationSeconds),
  );
  const uploadedMeasureMap = useMemo(() => {
    if (!measureMapCsv.trim()) {
      return {
        errors: [] as string[],
        format: null,
        timelineEndSeconds: null as number | null,
      };
    }
    const parsed = parseMeasureMapCsv(measureMapCsv, {
      timestampOffsetSeconds: noteperformerPlayback ? 1 : 0,
    });
    return {
      errors: parsed.errors,
      format: parsed.metadata.format,
      timelineEndSeconds: parsed.entries.reduce<number | null>(
        (maximum, entry) => entry.endSeconds === null
          ? maximum
          : Math.max(maximum ?? 0, entry.endSeconds),
        null,
      ),
    };
  }, [measureMapCsv, noteperformerPlayback]);
  const measureMapErrors = uploadedMeasureMap.errors;
  const uploadedMapEndSeconds = uploadedMeasureMap.timelineEndSeconds;
  const noteperformerOffsetApplied = noteperformerPlayback
    && uploadedMeasureMap.format === "plugin";
  const minimumDuration = tracks.length > 0
    && tracks.every((track) => track.durationSeconds !== null)
    ? Math.min(...tracks.map((track) => track.durationSeconds!))
    : null;
  const selectedMapEndSeconds = mapChoice === "upload"
    ? uploadedMapEndSeconds
    : mapChoice === "existing"
      ? measureMaps.find((map) => map.id === existingMapId)?.timelineEndSeconds ?? null
      : null;
  const mapTimelineError = minimumDuration !== null
    && selectedMapEndSeconds !== null
    && selectedMapEndSeconds
      > minimumDuration + Math.max(0.25, minimumDuration * 0.001);
  const validationErrors = useMemo(() => {
    const errors: string[] = [];
    if (!ensembleId) errors.push(t("errors.ensemble"));
    if (!name.trim()) errors.push(t("errors.name"));
    if (tracks.length === 0) errors.push(t("errors.files"));
    if (tracks.length > 32) errors.push(t("errors.fileLimit"));
    if (tracks.some((track) => !track.title.trim())) {
      errors.push(t("errors.playbackTitle"));
    }
    if (tracks.some((track) => track.durationSeconds === null)) {
      errors.push(t("errors.duration"));
    }
    const voiceTracks = tracks.filter((track) => track.role === "voice");
    const accompanimentTracks = tracks.filter(
      (track) => track.role === "accompaniment",
    );
    if (voiceTracks.length === 0) errors.push(t("errors.voiceRequired"));
    if (voiceTracks.some((track) => !track.voiceGroupId)) {
      errors.push(t("errors.mapping"));
    }
    if (mode === "traditional" && accompanimentTracks.length > 0) {
      errors.push(t("errors.traditionalRole"));
    }
    if (accompanimentTracks.length > 1) {
      errors.push(t("errors.accompaniment"));
    }
    if (mode === "mixer_ready" && durationValidation.status === "invalid") {
      errors.push(t("errors.syncMismatch"));
    }
    if (measureMapErrors.length > 0) errors.push(t("errors.measureMap"));
    if (mapTimelineError) errors.push(t("errors.measureMapTimeline"));
    if (mapChoice === "existing" && !existingMapId) {
      errors.push(t("errors.measureMapSelection"));
    }
    if (mapChoice === "upload" && !measureMapCsv.trim()) {
      errors.push(t("errors.measureMapFile"));
    }
    return [...new Set(errors)];
  }, [
    durationValidation.status,
    ensembleId,
    existingMapId,
    mapChoice,
    mapTimelineError,
    measureMapCsv,
    measureMapErrors.length,
    mode,
    name,
    t,
    tracks,
  ]);
  const canContinue = step < 3 || validationErrors.length === 0;

  function updateMode(nextMode: PlaybackImportMode) {
    setMode(nextMode);
    setTracks((current) => current.map((track) => {
      const role = nextMode === "traditional"
        ? "voice"
        : suggestPlaybackTrackRole(track.file.name);
      return mapTrack(track, role, availableVoiceGroups);
    }));
  }

  function updateEnsemble(nextEnsembleId: string) {
    setEnsembleId(nextEnsembleId);
    const nextGroups = voiceGroups.filter(
      (group) => group.ensembleId === nextEnsembleId,
    );
    setTracks((current) => current.map((track) =>
      mapTrack(track, track.role, nextGroups)));
  }

  async function selectAudioFiles(files: FileList | null) {
    if (!files) return;
    setMessage("");
    const selected = Array.from(files);
    setIdempotencyKey(crypto.randomUUID());
    if (selected.length > 32) {
      setMessage(t("errors.fileLimit"));
      return;
    }
    try {
      selected.forEach(validateBulkPlaybackAudioFile);
    } catch (error) {
      const errorCode = error instanceof Error ? error.message : "";
      setMessage(
        errorCode === "invalid_audio_size"
          ? t("errors.fileSize")
          : errorCode === "invalid_audio_filename"
            ? t("errors.fileName")
            : t("errors.fileType"),
      );
      return;
    }

    const initial = selected.map((file, index): EditableTrack => {
      const role = mode === "traditional" ? "voice" : suggestPlaybackTrackRole(file.name);
      const suggestion = role === "voice"
        ? suggestVoiceGroup(file.name, availableVoiceGroups)
        : null;
      return {
        key: `${file.name}:${file.size}:${file.lastModified}:${index}`,
        file,
        durationSeconds: null,
        durationError: false,
        role,
        voiceGroupId: suggestion?.voiceGroupId ?? "",
        title: displayTitle(file.name),
        inferred: Boolean(suggestion?.voiceGroupId),
      };
    });
    setTracks(initial);

    const inspected = await Promise.all(initial.map(async (track) => {
      try {
        return { ...track, durationSeconds: await audioDuration(track.file) };
      } catch {
        return { ...track, durationError: true };
      }
    }));
    setTracks(inspected);
  }

  async function selectMeasureMap(file: File | null) {
    setMeasureMapFileName(file?.name ?? "");
    setMeasureMapCsv(file ? await file.text() : "");
  }

  function pasteMeasureMap(text: string) {
    setMeasureMapFileName("");
    setMeasureMapCsv(text);
  }

  function updateNoteperformerPlayback(enabled: boolean) {
    setNoteperformerPlayback(enabled);
  }

  function updateTrack(key: string, changes: Partial<EditableTrack>) {
    setTracks((current) => current.map((track) =>
      track.key === key ? { ...track, ...changes, inferred: false } : track));
  }

  async function importPlaybacks() {
    if (validationErrors.length > 0 || saving) return;
    setSaving(true);
    setMessage("");
    setProgress(0);
    const reservations: ReservedBulkPlaybackUpload[] = [];
    let activeFileName = "";
    let failureStage: "upload" | "save" = "upload";

    try {
      for (const [index, track] of tracks.entries()) {
        activeFileName = track.file.name;
        const reservation = await reserveAndUploadBulkPlaybackFile(
          track.file,
          piece.id,
          organizationId,
          (fileProgress) => {
            setProgress(
              Math.floor(((index + fileProgress / 100) / tracks.length) * 100),
            );
          },
        );
        reservations.push(reservation);
      }

      failureStage = "save";
      setProgress(100);
      const imported = await importScopedBulkPlaybackSetAction(organizationId, {
        pieceId: piece.id,
        pieceSlug: piece.slug,
        ensembleId,
        mode,
        name,
        idempotencyKey,
        tracks: tracks.map((track, index) => ({
          pieceFileId: reservations[index]!.resourceId,
          role: track.role,
          voiceGroupId: track.role === "voice" ? track.voiceGroupId : null,
          durationSeconds: track.durationSeconds!,
          originalFilename: track.file.name,
          title: track.title,
          storagePath: reservations[index]!.objectName,
          reservationToken: reservations[index]!.reservationToken,
        })),
        existingMeasureMapId: mapChoice === "existing" ? existingMapId : null,
        measureMapCsv: mapChoice === "upload" ? measureMapCsv : null,
        noteperformerPlayback:
          mapChoice === "upload" && noteperformerPlayback,
      });
      if (imported.created) {
        completeBulkPlaybackUploads(reservations);
      } else {
        // A response-lost retry can use fresh upload reservations. The
        // canonical set already exists, so discard only those fresh objects.
        await cleanupBulkPlaybackUploads(reservations);
      }
      setResult({
        ...imported,
        trackLabels: tracks.map((track) => track.title),
        mode,
        hasAccompaniment: tracks.some((track) => track.role === "accompaniment"),
      });
      setStep(6);
      router.refresh();
    } catch (error) {
      await cleanupBulkPlaybackUploads(reservations);
      const errorMessage = error instanceof Error ? error.message : "";
      if (/session expired|sign in again|unauthenticated/iu.test(errorMessage)) {
        setMessage(t("errors.session"));
      } else if (failureStage === "upload") {
        setMessage(t("errors.upload", { file: activeFileName }));
      } else {
        setMessage(t("errors.save"));
      }
    } finally {
      setSaving(false);
    }
  }

  if (result) {
    return (
      <section className="space-y-5 rounded-xl border border-emerald-200 bg-emerald-50 p-5">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-emerald-800">
            {t("result.eyebrow")}
          </p>
          <h2 className="mt-1 text-2xl font-bold text-slate-950">{t("result.title")}</h2>
        </div>
        <ul className="space-y-2 text-sm text-slate-800">
          {result.trackLabels.map((label, index) => <li key={`${label}:${index}`}>✓ {label}</li>)}
          {result.measureMapId ? <li>✓ {t("measureMap")}</li> : null}
        </ul>
        {result.mode === "mixer_ready" ? (
          <div className="rounded-lg border border-emerald-200 bg-white p-4 text-sm text-slate-800">
            <p className="font-semibold">{t("result.mixerReadiness")}</p>
            <p className="mt-2">✓ {t("result.separateTracks")}</p>
            <p>✓ {t("result.durationValidated")}</p>
            <p>{result.hasAccompaniment ? "✓" : "—"} {t("result.accompanimentStatus")}</p>
          </div>
        ) : null}
        <Link className="inline-flex min-h-11 items-center rounded-lg bg-teal-700 px-4 py-2 font-semibold text-white" href={`${backPath}?tab=files`}>
          {t("result.back")}
        </Link>
      </section>
    );
  }

  return (
    <div className="space-y-6">
      <ol className="grid gap-2 text-sm sm:grid-cols-5" aria-label={t("stepsLabel")}>
        {[1, 2, 3, 4, 5].map((item) => (
          <li className={`rounded-lg border px-3 py-2 ${item === step ? "border-teal-700 bg-teal-50 font-semibold text-teal-900" : "border-slate-200 text-slate-600"}`} key={item}>
            {item}. {t(`steps.${item}`)}
          </li>
        ))}
      </ol>

      {step === 1 ? (
        <section className="space-y-5">
          <h2 className="text-xl font-semibold text-slate-950">{t("typeTitle")}</h2>
          <div className="grid gap-4 md:grid-cols-2">
            {(["traditional", "mixer_ready"] as const).map((value) => (
              <label className={`cursor-pointer rounded-xl border p-4 ${mode === value ? "border-teal-700 bg-teal-50" : "border-slate-200 bg-white"}`} key={value}>
                <span className="flex gap-3">
                  <input checked={mode === value} name="mode" onChange={() => updateMode(value)} type="radio" />
                  <span>
                    <span className="block font-semibold text-slate-950">{t(`mode.${value}.title`)}</span>
                    <span className="mt-1 block text-sm text-slate-600">{t(`mode.${value}.description`)}</span>
                  </span>
                </span>
              </label>
            ))}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="text-sm font-semibold text-slate-800">{t("ensemble")}</span>
              <select className={inputClass} value={ensembleId} onChange={(event) => updateEnsemble(event.target.value)}>
                {ensembles.map((ensemble) => <option key={ensemble.id} value={ensemble.id}>{ensemble.name}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="text-sm font-semibold text-slate-800">{t("setName")}</span>
              <input className={inputClass} maxLength={160} value={name} onChange={(event) => setName(event.target.value)} />
            </label>
          </div>
        </section>
      ) : null}

      {step === 2 ? (
        <section className="space-y-5">
          <h2 className="text-xl font-semibold text-slate-950">{t("filesTitle")}</h2>
          <label className="block rounded-xl border border-dashed border-slate-300 bg-white p-5">
            <span className="font-semibold text-slate-900">{t("audioFiles")}</span>
            <span className="mt-1 block text-sm text-slate-600">{t("audioHelp")}</span>
            <input className="mt-4 block w-full" accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg" multiple onChange={(event) => void selectAudioFiles(event.target.files)} type="file" />
          </label>
          {tracks.length > 0 ? <p className="text-sm text-slate-700">{t("selectedFiles", { count: tracks.length })}</p> : null}
          <fieldset className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
            <legend className="px-1 font-semibold text-slate-900">{t("measureMap")}</legend>
            {(["none", "existing", "upload"] as const).map((choice) => (
              <label className="flex min-h-11 items-center gap-3" key={choice}>
                <input checked={mapChoice === choice} name="mapChoice" onChange={() => setMapChoice(choice)} type="radio" />
                <span>{t(`mapChoice.${choice}`)}</span>
              </label>
            ))}
            {mapChoice === "existing" ? (
              <div>
                <select className={inputClass} value={existingMapId} onChange={(event) => setExistingMapId(event.target.value)}>
                  <option value="">{t("selectMeasureMap")}</option>
                  {measureMaps.map((map) => (
                    <option key={map.id} value={map.id}>
                      {map.audioTitle ?? t("measureMap")} · {new Date(map.importedAt).toLocaleDateString()}
                    </option>
                  ))}
                </select>
                {mapTimelineError ? <p className="mt-2 text-sm text-red-700">{t("errors.measureMapTimeline")}</p> : null}
              </div>
            ) : null}
            {mapChoice === "upload" ? (
              <div className="space-y-4 rounded-lg border border-slate-200 bg-slate-50 p-4">
                <p className="text-sm leading-6 text-slate-700">{t("measureMapInputHelp")}</p>
                <label className="flex items-start gap-3 rounded-lg border border-teal-200 bg-teal-50 px-4 py-3 text-sm text-teal-950">
                  <input
                    checked={noteperformerPlayback}
                    className="mt-0.5 h-5 w-5 shrink-0 accent-teal-700"
                    onChange={(event) => updateNoteperformerPlayback(event.target.checked)}
                    type="checkbox"
                  />
                  <span>
                    <span className="block font-semibold">{t("noteperformerPlayback")}</span>
                    <span className="mt-1 block leading-5">{t("noteperformerDescription")}</span>
                  </span>
                </label>
                <label className="block text-sm">
                  <span className="font-semibold text-slate-800">{t("measureMapFile")}</span>
                  <input className="mt-2 block w-full rounded-lg border border-slate-300 bg-white px-3 py-3" accept=".csv,.txt,text/csv,text/plain" onChange={(event) => void selectMeasureMap(event.target.files?.[0] ?? null)} type="file" />
                  {measureMapFileName ? <span className="mt-2 block text-slate-600">{measureMapFileName}</span> : null}
                </label>
                <label className="block text-sm">
                  <span className="font-semibold text-slate-800">{t("measureMapPaste")}</span>
                  <textarea
                    className="mt-2 min-h-48 w-full rounded-lg border border-slate-300 bg-white px-3 py-3 font-mono text-sm outline-none focus:border-teal-700"
                    onChange={(event) => pasteMeasureMap(event.target.value)}
                    placeholder={t("measureMapPastePlaceholder")}
                    spellCheck={false}
                    value={measureMapCsv}
                  />
                </label>
                {measureMapErrors.length > 0 ? <p className="text-sm text-red-700">{t("errors.measureMap")}</p> : null}
                {mapTimelineError ? <p className="text-sm text-red-700">{t("errors.measureMapTimeline")}</p> : null}
              </div>
            ) : null}
          </fieldset>
        </section>
      ) : null}

      {step === 3 ? (
        <section className="space-y-4">
          <div>
            <h2 className="text-xl font-semibold text-slate-950">{t("mappingTitle")}</h2>
            <p className="mt-1 text-sm text-slate-600">{t("mappingHelp")}</p>
            {mode === "mixer_ready" ? <p className="mt-3 rounded-lg border border-teal-200 bg-teal-50 p-3 text-sm text-teal-900">{t("mixerAudienceHelp")}</p> : null}
          </div>
          {tracks.map((track) => (
            <article className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 md:grid-cols-[minmax(0,1.4fr)_minmax(9rem,.7fr)_minmax(11rem,1fr)]" key={track.key}>
              <div className="min-w-0">
                <p className="truncate font-semibold text-slate-950" title={track.file.name}>{track.file.name}</p>
                <p className="mt-1 text-sm text-slate-600">
                  {track.durationSeconds === null ? t("durationReading") : formatDuration(track.durationSeconds)}
                </p>
                {track.inferred ? <p className="mt-1 text-xs font-semibold text-teal-700">{t("suggested")}</p> : null}
                {track.durationError ? <p className="mt-1 text-sm text-red-700">{t("errors.durationFile")}</p> : null}
                <label className="mt-3 block text-sm">
                  <span>{t("playbackTitle")}</span>
                  <input className={inputClass} maxLength={255} value={track.title} onChange={(event) => updateTrack(track.key, { title: event.target.value })} />
                  {!track.title.trim() ? <span className="mt-2 block text-red-700">{t("errors.playbackTitle")}</span> : null}
                </label>
              </div>
              <label className="block text-sm">
                <span className="font-semibold text-slate-800">{t("trackType")}</span>
                <select className={inputClass} disabled={mode === "traditional"} value={track.role} onChange={(event) => updateTrack(track.key, { role: event.target.value as PlaybackTrackRole, voiceGroupId: event.target.value === "accompaniment" ? "" : track.voiceGroupId })}>
                  <option value="voice">{t("voice")}</option>
                  {mode === "mixer_ready" ? <option value="accompaniment">{t("accompaniment")}</option> : null}
                </select>
              </label>
              <label className="block text-sm">
                <span className="font-semibold text-slate-800">{t(mode === "mixer_ready" ? "trackVoiceGroup" : "voiceGroup")}</span>
                <select className={inputClass} disabled={track.role === "accompaniment"} value={track.role === "voice" ? track.voiceGroupId : ""} onChange={(event) => updateTrack(track.key, { voiceGroupId: event.target.value })}>
                  <option value="">{track.role === "accompaniment" ? t("notApplicable") : t("selectVoiceGroup")}</option>
                  {availableVoiceGroups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
                </select>
              </label>
            </article>
          ))}
        </section>
      ) : null}

      {step === 4 ? (
        <section className="space-y-4">
          <h2 className="text-xl font-semibold text-slate-950">{t("validationTitle")}</h2>
          {validationErrors.length === 0 ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-900">✓ {t("validationReady")}</div>
          ) : (
            <ul className="space-y-2 rounded-xl border border-red-200 bg-red-50 p-4 text-red-900">
              {validationErrors.map((error) => <li key={error}>• {error}</li>)}
            </ul>
          )}
          {mode === "mixer_ready" ? (
            <div className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-700">
              <p className="font-semibold text-slate-950">{t("sync.title")}</p>
              <p className="mt-1">{t(`sync.${durationValidation.status}`)}</p>
              {durationValidation.spreadSeconds !== null && durationValidation.toleranceSeconds !== null ? (
                <p className="mt-1">{t("sync.details", { spread: durationValidation.spreadSeconds.toFixed(3), tolerance: durationValidation.toleranceSeconds.toFixed(3) })}</p>
              ) : null}
              <p className="mt-2 text-xs">{t("sync.scope")}</p>
            </div>
          ) : null}
        </section>
      ) : null}

      {step === 5 ? (
        <section className="space-y-4">
          <h2 className="text-xl font-semibold text-slate-950">{t("reviewTitle")}</h2>
          <dl className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2">
            <Summary label={t("piece")} value={piece.title} />
            <Summary label={t("playbackType")} value={t(`mode.${mode}.title`)} />
            <Summary label={t("ensemble")} value={ensembles.find((ensemble) => ensemble.id === ensembleId)?.name ?? "—"} />
            {mode === "mixer_ready" ? <Summary label={t("audience")} value={t("wholeEnsemble")} /> : null}
            <Summary label={t("fileCount")} value={String(tracks.length)} />
            <Summary label={t("accompaniment")} value={tracks.some((track) => track.role === "accompaniment") ? t("present") : t("notPresent")} />
            <Summary label={t("measureMap")} value={mapChoice === "none" ? t("notPresent") : mapChoice === "existing" ? t("reused") : measureMapFileName || t("pastedMeasureMap")} />
            {mapChoice === "upload" ? (
              <Summary
                label={t("measureMapTiming")}
                value={noteperformerOffsetApplied ? t("noteperformerApplied") : t("timestampsUnchanged")}
              />
            ) : null}
          </dl>
          <ul className="space-y-2 text-sm text-slate-700">
            {tracks.map((track) => (
              <li key={track.key}>
                {track.file.name} → {track.role === "accompaniment" ? t("accompaniment") : availableVoiceGroups.find((group) => group.id === track.voiceGroupId)?.name}
              </li>
            ))}
          </ul>
          <button className="min-h-12 rounded-lg bg-teal-700 px-5 py-3 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60" disabled={saving} onClick={() => void importPlaybacks()} type="button">
            {saving ? progress === 100 ? t("finalizing") : t("importing", { progress }) : t("importAction")}
          </button>
        </section>
      ) : null}

      {message ? <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800" role="alert">{message}</p> : null}
      <div className="flex flex-wrap justify-between gap-3 border-t border-slate-200 pt-4">
        <button className="min-h-11 rounded-lg border border-slate-300 px-4 py-2 font-semibold disabled:opacity-50" disabled={step === 1 || saving} onClick={() => setStep((current) => Math.max(1, current - 1))} type="button">{t("back")}</button>
        {step < 5 ? <button className="min-h-11 rounded-lg bg-teal-700 px-4 py-2 font-semibold text-white disabled:opacity-50" disabled={!canContinue || saving} onClick={() => setStep((current) => Math.min(5, current + 1))} type="button">{t("continue")}</button> : null}
      </div>
    </div>
  );
}

function Summary({ label, value }: Readonly<{ label: string; value: string }>) {
  return <div><dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</dt><dd className="mt-1 font-semibold text-slate-900">{value}</dd></div>;
}

function mapTrack(
  track: EditableTrack,
  role: PlaybackTrackRole,
  groups: readonly VoiceGroupOption[],
): EditableTrack {
  const suggestion = role === "voice" ? suggestVoiceGroup(track.file.name, groups) : null;
  return {
    ...track,
    role,
    voiceGroupId: suggestion?.voiceGroupId ?? "",
    inferred: Boolean(suggestion?.voiceGroupId),
  };
}

function displayTitle(fileName: string) {
  return normalizePlaybackFilename(fileName)
    .split(" ")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function formatDuration(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const remaining = seconds - minutes * 60;
  return `${String(minutes).padStart(2, "0")}:${remaining.toFixed(3).padStart(6, "0")}`;
}

function audioDuration(file: File) {
  return new Promise<number>((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const audio = document.createElement("audio");
    const finish = () => URL.revokeObjectURL(url);
    audio.preload = "metadata";
    audio.onloadedmetadata = () => {
      const duration = audio.duration;
      finish();
      if (Number.isFinite(duration) && duration > 0) resolve(duration);
      else reject(new Error("duration_unavailable"));
    };
    audio.onerror = () => {
      finish();
      reject(new Error("duration_unavailable"));
    };
    audio.src = url;
  });
}

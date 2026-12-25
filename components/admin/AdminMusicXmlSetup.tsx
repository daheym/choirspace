"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import {
  reanalyzeScopedMusicXmlPieceFileAction,
  saveScopedMusicXmlPartMappingsAction,
} from "@/lib/actions/scoped-admin-mutations";
import { useScopedAdminAction } from "@/components/admin/ScopedAdminMutationProvider";
import {
  isCurrentMusicXmlAnalysis,
  musicXmlDetectedParts,
} from "@/lib/musicxml-playback/analysis";
import type {
  MusicXmlPartMappingRow,
  MusicXmlPlaybackAnalysis,
  VoiceGroup,
} from "@/types/database";

type MappingChoice = "" | "accompaniment" | "other" | `voice:${string}`;

export function AdminMusicXmlSetup({
  analysis,
  mappings,
  sourceRevision,
  fileId,
  voiceGroups,
}: Readonly<{
  analysis?: MusicXmlPlaybackAnalysis | null;
  mappings?: readonly MusicXmlPartMappingRow[];
  sourceRevision: string;
  fileId: string;
  voiceGroups: readonly VoiceGroup[];
}>) {
  const t = useTranslations("musicXmlPlayback.adminSetup");
  const compatibilityT = useTranslations("musicXmlPlayback.compatibility");
  const warningsT = useTranslations("musicXmlPlayback.warnings");
  const reanalyze = useScopedAdminAction(
    reanalyzeScopedMusicXmlPieceFileAction,
  );
  const saveMappings = useScopedAdminAction(
    saveScopedMusicXmlPartMappingsAction,
  );
  const currentAnalysis = isCurrentMusicXmlAnalysis(analysis, sourceRevision)
    ? analysis ?? null
    : null;
  const detectedParts = currentAnalysis?.detected_parts;
  const parts = useMemo(
    () => musicXmlDetectedParts(detectedParts),
    [detectedParts],
  );
  const initialChoices = useMemo(
    () => Object.fromEntries(parts.map((part) => [
      part.sourcePartId,
      choiceForMapping(
        mappings?.find(
          (mapping) =>
            mapping.source_revision === sourceRevision &&
            mapping.source_part_id === part.sourcePartId,
        ),
      ),
    ])) as Record<string, MappingChoice>,
    [mappings, parts, sourceRevision],
  );
  const [choices, setChoices] = useState(initialChoices);
  const [pending, setPending] = useState<"analysis" | "mapping" | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function runAnalysis() {
    setPending("analysis");
    setMessage(null);
    try {
      const formData = new FormData();
      formData.set("id", fileId);
      const result = await reanalyze(formData);
      setMessage(
        result.status === "analysis_failed"
          ? t("analysisFailed")
          : t("analysisSaved"),
      );
    } catch {
      setMessage(t("analysisFailed"));
    } finally {
      setPending(null);
    }
  }

  async function save() {
    setPending("mapping");
    setMessage(null);
    try {
      const nextMappings: Array<{
        role: "voice" | "accompaniment" | "other";
        sourcePartId: string;
        voiceGroupId: string | null;
      }> = [];
      for (const [sourcePartId, choice] of Object.entries(choices)) {
        if (!choice) continue;
        if (choice.startsWith("voice:")) {
          nextMappings.push({
            role: "voice",
            sourcePartId,
            voiceGroupId: choice.slice("voice:".length),
          });
        } else if (choice === "accompaniment" || choice === "other") {
          nextMappings.push({ role: choice, sourcePartId, voiceGroupId: null });
        }
      }
      const formData = new FormData();
      formData.set("id", fileId);
      formData.set("source_revision", sourceRevision);
      formData.set("mappings", JSON.stringify(nextMappings));
      await saveMappings(formData);
      setMessage(t("mappingSaved"));
    } catch {
      setMessage(t("mappingFailed"));
    } finally {
      setPending(null);
    }
  }

  return (
    <section className="space-y-3 rounded-lg border border-slate-200 bg-white p-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-slate-950">{t("title")}</p>
          <p className="mt-1 text-sm text-slate-600">
            {currentAnalysis ? t(`status.${currentAnalysis.status}`) : t("status.notAnalyzed")}
          </p>
        </div>
        <button
          className="min-h-10 rounded-md border border-teal-700 px-3 py-2 text-sm font-semibold text-teal-800 disabled:opacity-60"
          disabled={pending !== null}
          onClick={runAnalysis}
          type="button"
        >
          {pending === "analysis" ? t("analyzing") : t("reanalyze")}
        </button>
      </div>

      {currentAnalysis?.reasons.map((reason) => (
        <p className="text-sm text-amber-900" key={reason}>
          {compatibilityT(reason)}
        </p>
      ))}
      {currentAnalysis?.warnings.map((warning) => (
        <p className="text-sm text-amber-900" key={warning}>
          {warningsT(warning)}
        </p>
      ))}

      {parts.length > 0 ? (
        <div className="space-y-3 border-t border-slate-200 pt-3">
          <p className="text-sm font-semibold text-slate-950">{t("detectedParts")}</p>
          <div className="space-y-2">
            {parts.map((part) => (
              <label
                className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(180px,1fr)] sm:items-center"
                key={part.sourcePartId}
              >
                <span className="min-w-0 text-sm text-slate-800">
                  <span className="block truncate font-semibold">{part.displayName}</span>
                  {part.instrumentName && part.instrumentName !== part.displayName ? (
                    <span className="block truncate text-xs text-slate-500">{part.instrumentName}</span>
                  ) : null}
                </span>
                <select
                  aria-label={t("roleFor", { part: part.displayName })}
                  className="min-h-10 rounded-md border border-slate-300 bg-white px-3 text-sm"
                  onChange={(event) => setChoices((current) => ({
                    ...current,
                    [part.sourcePartId]: event.target.value as MappingChoice,
                  }))}
                  value={choices[part.sourcePartId] ?? ""}
                >
                  <option value="">{t("unmapped")}</option>
                  {voiceGroups.map((voiceGroup) => (
                    <option key={voiceGroup.id} value={`voice:${voiceGroup.id}`}>
                      {voiceGroup.name}
                    </option>
                  ))}
                  <option value="accompaniment">{t("accompaniment")}</option>
                  <option value="other">{t("ensemble")}</option>
                </select>
              </label>
            ))}
          </div>
          <button
            className="min-h-10 rounded-md bg-teal-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
            disabled={pending !== null}
            onClick={save}
            type="button"
          >
            {pending === "mapping" ? t("saving") : t("saveMapping")}
          </button>
        </div>
      ) : null}
      {message ? (
        <p aria-live="polite" className="text-sm text-slate-700">{message}</p>
      ) : null}
    </section>
  );
}

function choiceForMapping(
  mapping: MusicXmlPartMappingRow | undefined,
): MappingChoice {
  if (!mapping) return "";
  if (mapping.role === "voice" && mapping.voice_group_id) {
    return `voice:${mapping.voice_group_id}`;
  }
  return mapping.role === "voice" ? "" : mapping.role;
}

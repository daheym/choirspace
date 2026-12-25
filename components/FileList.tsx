import { resolvePracticePassageLoop } from "@/lib/practice-passage-loop";
import { mappedTaskLoop } from "@/lib/practice/task";
import { PracticeAudioPlayer } from "@/components/PracticeAudioPlayer";
import { OfflinePracticeAudioPlayer } from "@/components/offline/OfflineMedia";
import { getTranslations } from "next-intl/server";
import { fileTypeLabel } from "@/lib/format";
import type { MeasureMapEntry } from "@/lib/measure-maps";
import type { PieceFile } from "@/types/database";
import type { OfflinePackageAssetDescriptor } from "@/lib/offline/types";
import {
  voiceAudienceLabel,
  type VoiceGroupAudienceLink,
} from "@/lib/voice-groups";

export type SignedPieceFile = PieceFile & {
  signedUrl: string | null;
  voice_group_audience_links?: VoiceGroupAudienceLink[];
};

type FileListProps = {
  files: SignedPieceFile[];
  type: "pdf" | "audio" | "musicxml" | "text" | "other";
  emptyText?: string;
  measureMapsByAudioFileId?: Record<string, MeasureMapEntry[]>;
  loopEndTrimMsByAudioFileId?: Record<string, number | null>;
  offlineAssets?: readonly OfflinePackageAssetDescriptor[];
  initialRange?: { id: string; startMeasure: number | null; endMeasure: number | null; defaultTempoPercent: number; audioFileId?: string | null; audioStartSeconds?: number | null; audioEndSeconds?: number | null };
};

export async function FileList({
  files,
  type,
  emptyText,
  measureMapsByAudioFileId = {},
  loopEndTrimMsByAudioFileId = {},
  offlineAssets = [],
  initialRange,
}: FileListProps) {
  const t = await getTranslations("pieces");
  const taskT = await getTranslations("practiceTask");
  const audience = await getTranslations("voiceGroups.audience");
  const visibleFiles = files.filter((file) => file.file_type === type);

  if (visibleFiles.length === 0) {
    return (
      <p className="rounded-lg border border-dashed border-slate-300 px-4 py-5 text-sm text-slate-600">
        {emptyText ?? t("noPieces")}
      </p>
    );
  }

  if (type === "audio") {
    const offlineAssetsById = new Map(
      offlineAssets.map((asset) => [asset.assetId, asset]),
    );
    return (
      <div className="space-y-3">
        {visibleFiles.map((file) => {
          const offlineAsset = offlineAssetsById.get(file.id);
          const loop = initialRange ? mappedTaskLoop(measureMapsByAudioFileId[file.id] ?? [], initialRange.startMeasure, initialRange.endMeasure) : null;
          const recordingLoop = initialRange?.audioFileId === file.id ? resolvePracticePassageLoop({ audioStartSeconds: initialRange.audioStartSeconds ?? null,
            audioEndSeconds: initialRange.audioEndSeconds ?? null, startMeasure: initialRange.startMeasure, endMeasure: initialRange.endMeasure,
            mapEntries: measureMapsByAudioFileId[file.id] }) : loop;
          const rangeProps = { loopStart: recordingLoop?.startSeconds ?? null, loopEnd: recordingLoop?.endSeconds ?? null, defaultPlaybackRate: (initialRange?.defaultTempoPercent ?? 100) / 100 };
          const player = offlineAsset ? (
            <OfflinePracticeAudioPlayer
              asset={offlineAsset}
              {...rangeProps}
              loopEndTrimMs={loopEndTrimMsByAudioFileId[file.id]}
              mapEntries={measureMapsByAudioFileId[file.id]}
              title={file.title}
            />
          ) : file.signedUrl ? (
            <PracticeAudioPlayer
              {...rangeProps}
              loopEndTrimMs={loopEndTrimMsByAudioFileId[file.id]}
              mapEntries={measureMapsByAudioFileId[file.id]}
              title={file.title}
              src={file.signedUrl}
            />
          ) : (
            <UnavailableFile
              message={t("fileCannotOpen", { title: file.title })}
            />
          );
          return <div key={`${file.id}:${initialRange?.id ?? ""}:${rangeProps.loopStart}:${rangeProps.loopEnd}:${rangeProps.defaultPlaybackRate}`} className="space-y-2">
            {initialRange && recordingLoop?.startSeconds == null ? (
              <p role="status" className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">{taskT("mappingUnavailable")}</p>
            ) : null}
            {player}
          </div>;
        })}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {visibleFiles.map((file) =>
        file.signedUrl ? (
          <FileLink
            file={file}
            href={file.signedUrl}
            key={file.id}
            label={
              type === "pdf"
                ? voiceAudienceLabel(file, audience("all"))
                : fileTypeLabel(file.file_type, t)
            }
            t={t}
          />
        ) : (
          <UnavailableFile
            key={file.id}
            message={t("fileCannotOpen", { title: file.title })}
          />
        ),
      )}
    </div>
  );
}

function FileLink({
  file,
  href,
  label,
  t,
}: {
  file: SignedPieceFile;
  href: string;
  label: string;
  t: (key: string) => string;
}) {
  const isPreview = href.startsWith("/");

  return (
    <a
      href={href}
      target={isPreview ? undefined : "_blank"}
      rel={isPreview ? undefined : "noreferrer"}
      className="flex min-h-14 items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3 text-left shadow-sm transition hover:border-slate-300"
    >
      <span>
        <span className="block font-semibold text-slate-950">{file.title}</span>
        <span className="block text-sm text-slate-500">
          {label}
        </span>
      </span>
      <span className="text-sm font-semibold text-teal-700">
        {fileActionLabel(file, t)}
      </span>
    </a>
  );
}

function fileActionLabel(
  file: SignedPieceFile,
  t: (key: string) => string,
) {
  if (file.file_type === "pdf") {
    return t("openPdf");
  }

  if (file.file_type === "musicxml") {
    return t("openInteractiveView");
  }

  return t("open");
}

function UnavailableFile({ message }: { message: string }) {
  return (
    <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
      {message}
    </div>
  );
}

"use client";

import { useEffect, useState, type ComponentProps } from "react";
import { useTranslations } from "next-intl";
import { MusicExerciseViewer } from "@/components/MusicExerciseViewer";
import { MusicXmlViewer } from "@/components/MusicXmlViewer";
import { MusicXmlPracticePlayer } from "@/components/MusicXmlPracticePlayer";
import { PracticeAudioPlayer } from "@/components/PracticeAudioPlayer";
import {
  VoiceMixerPlayer,
  type VoiceMixerInitialPassage,
} from "@/components/VoiceMixerPlayer";
import { PdfViewer } from "@/components/pdf/PdfViewer";
import type { PdfViewerAnnotationContext } from "@/components/pdf/PdfViewer";
import {
  OfflineAssetUnavailableError,
  isOfflineAssetReady,
  readEncryptedOfflineAsset,
} from "@/lib/offline/asset-store";
import {
  cacheOpenedMixerGroup,
  resolvePracticeAsset,
  retainDownloadedPracticeMedia,
  type ResolvedPracticeAsset,
} from "@/lib/offline/asset-resolver";
import { isOfflineSavingPaused } from "@/lib/offline/storage-pause";
import { practiceMediaMemorySignal } from "@/lib/offline/practice-media-memory";
import { scoreSourcesInvalidatedEvent } from "@/lib/offline/score-source-events";
import { useScoreSources } from "@/components/offline/ScoreSourceProvider";
import { scoreAssetKey } from "@/lib/offline/score-source-session";
import type { OfflinePackageAssetDescriptor, OfflinePiecePackageManifest } from "@/lib/offline/types";
import { offlineManifestKey } from "@/lib/offline/types";
import type { VoiceMixerPlaybackSet } from "@/lib/voice-mixer/model";

type ResolvedUrlState =
  | { status: "loading"; url: null }
  | { status: "ready"; url: string; prepareSource?: (signal: AbortSignal) => Promise<ResolvedPracticeAsset> }
  | { status: "error"; url: null };

export function OfflinePracticeAudioPlayer({
  allowRemote = true,
  asset,
  ...props
}: Omit<ComponentProps<typeof PracticeAudioPlayer>, "src" | "prepareSource"> & {
  allowRemote?: boolean;
  asset: OfflinePackageAssetDescriptor;
}) {
  const state = useOfflineAssetUrl(asset, allowRemote, "audio");
  if (state.status !== "ready") return <OfflineAssetState status={state.status} />;
  return <PracticeAudioPlayer {...props} src={state.url} prepareSource={state.prepareSource} />;
}

export function OfflineMusicExerciseViewer({
  allowRemote = true,
  asset,
  ...props
}: Omit<ComponentProps<typeof MusicExerciseViewer>, "src"> & {
  allowRemote?: boolean;
  asset: OfflinePackageAssetDescriptor;
}) {
  const state = useOfflineAssetUrl(asset, allowRemote, "score");
  if (state.status !== "ready") return <OfflineAssetState status={state.status} onRetry={state.retry} />;
  return <MusicExerciseViewer {...props} src={state.url} />;
}

export function OfflineMusicXmlViewer({
  allowRemote = true,
  asset,
  ...props
}: Omit<ComponentProps<typeof MusicXmlViewer>, "src"> & {
  allowRemote?: boolean;
  asset: OfflinePackageAssetDescriptor;
}) {
  const state = useOfflineAssetUrl(asset, allowRemote, "score");
  if (state.status !== "ready") return <OfflineAssetState status={state.status} onRetry={state.retry} />;
  return <MusicXmlViewer {...props} src={state.url} />;
}

/** Internal rollout hook: resolves encrypted local bytes before any remote URL. */
export function OfflineMusicXmlPracticePlayer({
  allowRemote = true,
  asset,
  ...props
}: Omit<
  ComponentProps<typeof MusicXmlPracticePlayer>,
  "sourceFileId" | "sourceFileName" | "sourceRevision" | "src"
> & {
  allowRemote?: boolean;
  asset: OfflinePackageAssetDescriptor;
}) {
  const state = useOfflineAssetUrl(asset, allowRemote, "score");
  if (state.status !== "ready") {
    return <OfflineAssetState status={state.status} onRetry={state.retry} />;
  }
  return (
    <MusicXmlPracticePlayer
      {...props}
      sourceFileId={asset.assetId}
      sourceFileName={
        asset.mimeType === "application/vnd.recordare.musicxml"
          ? `${asset.assetId}.mxl`
          : `${asset.assetId}.musicxml`
      }
      sourceRevision={asset.remoteFingerprint}
      src={state.url}
    />
  );
}

export function OfflinePdfViewer({
  allowRemote = true,
  annotationContext = null,
  files,
}: {
  allowRemote?: boolean;
  annotationContext?: PdfViewerAnnotationContext | null;
  files: readonly {
    asset: OfflinePackageAssetDescriptor;
    id: string;
    title: string;
  }[];
}) {
  const sources = useScoreSources();
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<
    | { key: string; status: "ready"; files: { id: string; signedUrl: string; title: string }[]; memorySignal: AbortSignal }
    | { key: string; status: "error"; files: [] }
  >({ key: "", status: "error", files: [] });
  const requestKey = JSON.stringify([attempt, files.map((file) => scoreAssetKey(file.asset))]);

  useEffect(() => {
    if (sources === null) return;
    let active = true;
    const memorySignal = practiceMediaMemorySignal();
    const releases: (() => void)[] = [];
    void Promise.all(
      files.map(async (file) => {
        const resolved = sources
          ? await sources.session.get(file.asset, sources.initialUrls.get(scoreAssetKey(file.asset)), allowRemote)
          : await resolvePracticeAsset(file.asset, { allowRemote, memory: "reuse" });
        if (!sources) {
          if (!active) resolved.release();
          else releases.push(resolved.release);
        }
        return { id: file.id, signedUrl: resolved.url, title: file.title };
      }),
    ).then(
      (resolvedFiles) => {
        if (active) setState({ key: requestKey, status: "ready", files: resolvedFiles, memorySignal });
        else releases.forEach((release) => release());
      },
      () => {
        releases.forEach((release) => release());
        if (active) setState({ key: requestKey, status: "error", files: [] });
      },
    );
    return () => {
      active = false;
      releases.forEach((release) => release());
    };
  }, [allowRemote, files, requestKey, sources]);

  if (sources?.invalidated) return <OfflineAssetState status="error" />;
  if (sources === null) return <OfflineAssetState status="loading" />;
  if (state.key !== requestKey) return <OfflineAssetState status="loading" />;
  if (state.status !== "ready") return <OfflineAssetState status="error" onRetry={sources ? () => setAttempt((value) => value + 1) : undefined} />;
  return <PdfViewer
    annotationContext={annotationContext}
    files={state.files}
    retainDownloadedPdf={allowRemote ? (fileId, read) => {
      const file = files.find((candidate) => candidate.id === fileId);
      if (file) void retainDownloadedPracticeMedia(file.asset, read, state.memorySignal).catch(() => undefined);
    } : undefined}
    recoverSource={sources ? async (fileId, explicitRetry) => {
      const file = files.find((candidate) => candidate.id === fileId);
      if (!file) throw new Error("score_source_unavailable");
      const resolved = await (explicitRetry
        ? sources.session.retry(file.asset, allowRemote)
        : sources.session.recover(file.asset, allowRemote));
      return resolved.url;
    } : undefined}
  />;
}

export function OfflineVoiceMixerPlayer({
  allowRemote = true,
  assets,
  cacheManifest,
  initialPassage = null,
  memberVoiceGroupId,
  playbackSets,
}: {
  allowRemote?: boolean;
  assets: readonly OfflinePackageAssetDescriptor[];
  cacheManifest?: OfflinePiecePackageManifest;
  initialPassage?: VoiceMixerInitialPassage | null;
  memberVoiceGroupId: string | null;
  playbackSets: readonly VoiceMixerPlaybackSet[];
}) {
  const [state, setState] = useState<
    | { key: string; status: "ready"; sets: readonly VoiceMixerPlaybackSet[] }
    | { key: string; status: "error"; sets: readonly VoiceMixerPlaybackSet[] }
  >({ key: "", status: "error", sets: [] });
  const requestKey = playbackSets
    .flatMap((set) => set.tracks.map((track) => {
      const asset = assets.find((candidate) => candidate.assetId === track.pieceFileId);
      return asset ? `${offlineManifestKey(asset)}:${asset.remoteFingerprint}` : track.pieceFileId;
    }))
    .join("|");

  useEffect(() => {
    let active = true;
    const releases: (() => void)[] = [];
    const assetsById = new Map(assets.map((asset) => [asset.assetId, asset]));
    const invalidate = () => {
      active = false;
      releases.forEach((release) => release());
      setState({ key: requestKey, status: "error", sets: [] });
    };
    window.addEventListener(scoreSourcesInvalidatedEvent, invalidate);
    void (async () => {
      const useMemory = allowRemote && assets.length > 0 && isOfflineSavingPaused(assets[0]);
      if (allowRemote && cacheManifest) {
        await Promise.all(cacheManifest.mixerSets.map((group) =>
          cacheOpenedMixerGroup(group, assets).catch(() => undefined)));
      }
      return Promise.all(
      playbackSets.map(async (set) => ({
        ...set,
        tracks: await Promise.all(
          set.tracks.map(async (track) => {
            const asset = assetsById.get(track.pieceFileId);
            if (!asset) throw new Error("offline_mixer_asset_missing");
            const local = await readEncryptedOfflineAsset(asset);
            if (local) {
              return {
                ...track,
                encodedAudio: local.plaintext,
                signedUrl: null,
              };
            }
            if (!allowRemote) throw new OfflineAssetUnavailableError();
            if (useMemory) {
              return {
                ...track,
                encodedAudio: null,
                signedUrl: null,
                prepareSource: (signal: AbortSignal) => resolvePracticeAsset(asset, { memory: "download", signal }),
              };
            }
            const resolved = await resolvePracticeAsset(asset, { allowRemote });
            if (active) releases.push(resolved.release);
            else resolved.release();
            return {
              ...track,
              encodedAudio: null,
              signedUrl: resolved.url,
            };
          }),
        ),
      })),
      );
    })().then(
      (sets) => {
        if (active) setState({ key: requestKey, status: "ready", sets });
        else releases.forEach((release) => release());
      },
      () => {
        releases.forEach((release) => release());
        if (active) setState({ key: requestKey, status: "error", sets: [] });
      },
    );
    return () => {
      active = false;
      window.removeEventListener(scoreSourcesInvalidatedEvent, invalidate);
      releases.forEach((release) => release());
    };
  }, [allowRemote, assets, cacheManifest, playbackSets, requestKey]);

  if (state.key !== requestKey) return <OfflineAssetState status="loading" />;
  if (state.status !== "ready") return <OfflineAssetState status="error" />;
  return (
    <VoiceMixerPlayer
      initialPassage={initialPassage}
      memberVoiceGroupId={memberVoiceGroupId}
      playbackSets={state.sets}
    />
  );
}

function useOfflineAssetUrl(
  asset: OfflinePackageAssetDescriptor,
  allowRemote: boolean,
  media: "audio" | "score",
): ResolvedUrlState & { retry?: () => void } {
  const scoreSources = useScoreSources();
  const sources = media === "score" ? scoreSources : undefined;
  const [attempt, setAttempt] = useState(0);
  const requestKey = JSON.stringify([scoreAssetKey(asset), attempt]);
  const [state, setState] = useState<ResolvedUrlState & { key: string }>({
    key: "",
    status: "loading",
    url: null,
  });
  useEffect(() => {
    if (sources === null) return;
    let active = true;
    let release: () => void = () => {};
    async function resolve() {
      if (sources) return sources.session.get(asset, sources.initialUrls.get(scoreAssetKey(asset)), allowRemote);
      // Automatic packages still preload Learning material. A player outside
      // that package should not fetch a recording just to display controls.
      if (media === "audio" && allowRemote &&
          (isOfflineSavingPaused(asset) || !await isOfflineAssetReady(asset).catch(() => false))) {
        return {
          release: () => undefined,
          url: "",
          prepareSource: (signal: AbortSignal) => resolvePracticeAsset(asset, { memory: "download", signal }),
        };
      }
      return resolvePracticeAsset(asset, { allowRemote, memory: "download" });
    }
    void resolve().then(
      (resolved) => {
        release = sources ? () => {} : resolved.release;
        if (active) setState({
          key: requestKey, status: "ready", url: resolved.url,
          prepareSource: "prepareSource" in resolved ? resolved.prepareSource : undefined,
        });
        else release();
      },
      () => {
        if (active) setState({ key: requestKey, status: "error", url: null });
      },
    );
    return () => {
      active = false;
      release();
    };
  }, [allowRemote, asset, media, requestKey, sources]);
  if (sources?.invalidated) return { status: "error", url: null };
  if (sources === null) return { status: "loading", url: null };
  return state.key === requestKey
    ? { ...state, retry: sources ? () => setAttempt((value) => value + 1) : undefined }
    : { status: "loading", url: null };
}

function OfflineAssetState({ status, onRetry }: { status: "loading" | "error"; onRetry?: () => void }) {
  const t = useTranslations("offline.assets");
  return (
    <p
      className={`rounded-lg border px-4 py-3 text-sm ${
        status === "error"
          ? "border-amber-200 bg-amber-50 text-amber-900"
          : "border-slate-200 bg-slate-50 text-slate-600"
      }`}
      role="status"
    >
      {t(status === "error" ? "unavailable" : "loading")}
      {status === "error" && onRetry ? (
        <button className="ml-3 min-h-11 underline" onClick={onRetry} type="button">{t("retry")}</button>
      ) : null}
    </p>
  );
}

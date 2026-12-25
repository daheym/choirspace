"use client";

import Link from "next/link";
import { WorkspaceIcon } from "@/components/workspace/WorkspaceIcon";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { MusicXmlViewer } from "@/components/MusicXmlViewer";
import { PdfViewer } from "@/components/pdf/PdfViewer";
import {
  resolvePracticeAsset,
  type ResolvedPracticeAsset,
} from "@/lib/offline/asset-resolver";
import type {
  ConcertModeModel,
  ConcertScoreCandidate,
} from "@/lib/concerts/concert-mode-server";
import { buildOfflineConcertManifest } from "@/lib/concerts/offline-manifest";
import { isOfflineConcertReady } from "@/lib/offline/concert-package";
import { syncOfflineConcertPackage } from "@/lib/offline/concert-sync";
import { isOfflineAssetReady } from "@/lib/offline/asset-store";
import { readOfflineConcertPackage } from "@/lib/offline/metadata-store";
import { offlineConcertPackageKey } from "@/lib/offline/types";
import {
  adjacentConcertProgramIndex,
  initialConcertProgramIndex,
} from "@/lib/concerts/navigation";

export function ConcertModeShell({
  exitHref,
  offlineExit = false,
  model,
  showOfflinePanelInitially = false,
}: Readonly<{
  exitHref: string;
  offlineExit?: boolean;
  model: ConcertModeModel;
  showOfflinePanelInitially?: boolean;
}>) {
  const t = useTranslations("concertMode");
  const pieces = useTranslations("pieces");
  const ExitLink = offlineExit ? "a" : Link;
  const firstPieceIndex = initialConcertProgramIndex(model.program);
  const [currentIndex, setCurrentIndex] = useState(firstPieceIndex);
  const [programOpen, setProgramOpen] = useState(false);
  const [offlinePanelOpen, setOfflinePanelOpen] = useState(
    showOfflinePanelInitially,
  );
  const [offlineStatus, setOfflineStatus] = useState<
    "checking" | "downloading" | "error" | "not_ready" | "ready" | "stale"
  >("checking");
  const [offlineProgress, setOfflineProgress] = useState({ completed: 0, total: 0 });
  const [scoreChoices, setScoreChoices] = useState<Record<string, string>>(
    () => Object.fromEntries(
      model.program.flatMap((item) =>
        item.piece?.resolvedCandidateId
          ? [[item.piece.pieceId, item.piece.resolvedCandidateId]]
          : []
      ),
    ),
  );
  const rootRef = useRef<HTMLDivElement>(null);
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [fullscreenAvailable] = useState(
    () => typeof document !== "undefined" && "requestFullscreen" in document.documentElement,
  );
  const [wakeLockAvailable] = useState(
    () => typeof navigator !== "undefined" && "wakeLock" in navigator,
  );
  const current = model.program[currentIndex] ?? model.program[firstPieceIndex];
  const pieceItems = useMemo(
    () => model.program.filter((item) => item.itemType === "piece"),
    [model.program],
  );
  const offlineManifest = useMemo(
    () => buildOfflineConcertManifest(model, scoreChoices),
    [model, scoreChoices],
  );
  const offlineComplete = isOfflineConcertReady(offlineManifest);
  const knownDownloadSize = offlineManifest.assets.reduce(
    (total, asset) => total + (asset.expectedSize ?? 0),
    0,
  );
  const knownSizeCount = offlineManifest.assets.filter(
    (asset) => asset.expectedSize !== null,
  ).length;

  useEffect(() => {
    let active = true;
    const packageKey = offlineConcertPackageKey({
      ...offlineManifest,
      concertId: offlineManifest.concert.id,
      ensembleId: offlineManifest.ensemble.id,
    });
    void readOfflineConcertPackage(packageKey).then(async (record) => {
      if (!active) return;
      if (!record) {
        setOfflineStatus("not_ready");
        return;
      }
      if (record.manifest.programFingerprint !== model.programFingerprint) {
        setOfflineStatus("stale");
        return;
      }
      const ready = await Promise.all(
        record.manifest.assets.map(isOfflineAssetReady),
      );
      if (active) setOfflineStatus(
        record.status === "ready" && ready.every(Boolean) ? "ready" : "not_ready",
      );
    }).catch(() => {
      if (active) setOfflineStatus("error");
    });
    return () => {
      active = false;
    };
  }, [model.programFingerprint, offlineManifest]);
  const musicalPosition = current?.piece
    ? pieceItems.findIndex((item) => item.id === current.id) + 1
    : null;

  const previousProgramItem = useCallback(() => {
    setCurrentIndex((index) =>
      adjacentConcertProgramIndex(index, -1, model.program.length)
    );
  }, [model.program.length]);
  const nextProgramItem = useCallback(() => {
    setCurrentIndex((index) =>
      adjacentConcertProgramIndex(index, 1, model.program.length)
    );
  }, [model.program.length]);

  const requestWakeLock = useCallback(async () => {
    if (!("wakeLock" in navigator) || document.visibilityState !== "visible") return;
    try {
      wakeLockRef.current ??= await (
        navigator as Navigator & { wakeLock: WakeLockLike }
      ).wakeLock.request("screen");
      wakeLockRef.current.addEventListener("release", () => {
        wakeLockRef.current = null;
      }, { once: true });
    } catch {
      // Wake Lock is a progressive enhancement; performance navigation remains usable.
    }
  }, []);

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") void requestWakeLock();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      void wakeLockRef.current?.release();
      wakeLockRef.current = null;
    };
  }, [requestWakeLock]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isInteractiveTarget(event.target) || current?.piece) return;
      if (event.key === "ArrowLeft" || event.key === "PageUp") {
        event.preventDefault();
        previousProgramItem();
      } else if (event.key === "ArrowRight" || event.key === "PageDown") {
        event.preventDefault();
        nextProgramItem();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [current?.piece, nextProgramItem, previousProgramItem]);

  useEffect(() => {
    const onFullscreenChange = () => {
      setIsFullscreen(document.fullscreenElement === rootRef.current);
    };
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", onFullscreenChange);
  }, []);

  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement === rootRef.current) {
        await document.exitFullscreen();
      } else {
        void requestWakeLock();
        await rootRef.current?.requestFullscreen();
      }
    } catch {
      // The focused route is the supported fallback.
    }
  }

  async function exitMode() {
    void wakeLockRef.current?.release();
    if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => undefined);
    }
  }

  async function prepareOffline() {
    if (!offlineComplete) {
      setOfflinePanelOpen(true);
      return;
    }
    setOfflineStatus("downloading");
    setOfflineProgress({ completed: 0, total: offlineManifest.assets.length });
    try {
      await syncOfflineConcertPackage({
        manifest: offlineManifest,
        onProgress: (completed, total) => setOfflineProgress({ completed, total }),
      });
      setOfflineStatus("ready");
    } catch {
      setOfflineStatus("error");
    }
  }

  if (!current) return null;
  const selectedCandidate = current.piece
    ? current.piece.candidates.find(
        (candidate) => scoreChoices[current.piece!.pieceId] === candidate.fileId,
      ) ?? null
    : null;

  return (
    <div
      className="fixed inset-0 z-[100] flex min-h-dvh flex-col overflow-hidden bg-slate-950 text-white"
      ref={rootRef}
      onPointerDown={() => void requestWakeLock()}
    >
      <header className={`grid shrink-0 items-center gap-2 border-b border-white/15 bg-slate-950 p-2 sm:flex sm:px-4 ${fullscreenAvailable || wakeLockAvailable ? "grid-cols-2" : "grid-cols-3"}`}>
        <ExitLink
          className="inline-flex min-h-11 items-center justify-center rounded-lg border border-white/25 px-1 sm:px-3 text-sm font-semibold"
          href={exitHref}
          onClick={() => void exitMode()}
        >
          {offlineExit ? <WorkspaceIcon className="mr-1.5 size-4" name="arrowLeft" /> : null}
          {offlineExit ? pieces("backToConcerts") : t("exit")}
        </ExitLink>
        <div className="order-first col-span-full w-full min-w-0 flex-none text-center sm:order-none sm:w-auto sm:flex-1">
          <p className="truncate text-xs text-slate-300">{model.concert.title}</p>
          <h1 className="truncate text-sm font-semibold sm:text-base">{current.title}</h1>
          <p className="text-xs text-slate-400">
            {current.isEncore ? <span className="mr-2 font-semibold text-teal-200">{t("encore")}</span> : null}
            {musicalPosition
              ? t("pieceProgress", { current: musicalPosition, total: pieceItems.length })
              : current.itemType === "song"
                ? t("songWithoutScore")
                : t("nonMusicalItem")}
          </p>
        </div>
        {fullscreenAvailable ? (
          <button
            className="min-h-11 rounded-lg border border-white/25 px-1 text-sm font-semibold [overflow-wrap:anywhere] sm:px-3"
            onClick={() => void toggleFullscreen()}
            type="button"
          >
            {t(isFullscreen ? "leaveFullscreen" : "fullscreen")}
          </button>
        ) : wakeLockAvailable ? (
          <button
            className="min-h-11 rounded-lg border border-white/25 px-1 text-sm font-semibold [overflow-wrap:anywhere] sm:px-3"
            onClick={() => void requestWakeLock()}
            type="button"
          >
            {t("keepAwake")}
          </button>
        ) : null}
        <button
          aria-expanded={programOpen}
          className="min-h-11 rounded-lg border border-white/25 px-1 text-sm font-semibold [overflow-wrap:anywhere] sm:px-3"
          onClick={() => setProgramOpen((open) => !open)}
          type="button"
        >
          {t("program")}
        </button>
        <button
          aria-expanded={offlinePanelOpen}
          className={`min-h-11 rounded-lg px-1 text-sm font-semibold [overflow-wrap:anywhere] sm:px-3 ${
            offlineStatus === "ready"
              ? "bg-emerald-700 text-white"
              : "border border-white/25"
          }`}
          onClick={() => setOfflinePanelOpen((open) => !open)}
          type="button"
        >
          {offlineStatus === "ready" ? t("offlineReady") : t("offline")}
        </button>
      </header>

      <main className={selectedCandidate?.kind === "pdf"
        ? "relative min-h-0 flex-1 overflow-hidden bg-slate-900 text-slate-950"
        : "min-h-0 flex-1 overflow-auto bg-slate-100 text-slate-950"}
      >
        {current.itemType !== "piece" ? (
          <BreakScreen
            currentIndex={currentIndex}
            model={model}
            next={nextProgramItem}
            previous={previousProgramItem}
          />
        ) : !current.piece || current.piece.scoreIssue === "missing" ? (
          <ScoreUnavailable
            next={nextProgramItem}
            pieceTitle={current.title}
            previous={previousProgramItem}
          />
        ) : !selectedCandidate ? (
          <ScoreChoice
            candidates={current.piece.candidates}
            onChoose={(fileId) => setScoreChoices((choices) => ({
              ...choices,
              [current.piece!.pieceId]: fileId,
            }))}
            pieceTitle={current.piece.title}
          />
        ) : (
          <ConcertScoreView
            candidate={selectedCandidate}
            ensembleId={model.ensemble.id}
            key={selectedCandidate.fileId}
            next={nextProgramItem}
            organizationId={model.organizationId}
            previous={previousProgramItem}
            readOnly={offlineExit}
            userId={model.userId}
          />
        )}
      </main>

      {selectedCandidate?.kind === "musicxml" ||
          current.itemType !== "piece" || !selectedCandidate ? (
        <nav className="grid shrink-0 grid-cols-2 gap-2 border-t border-white/15 bg-slate-950 p-2">
          <button
            className="min-h-12 rounded-lg border border-white/25 px-1 text-sm font-semibold disabled:opacity-35 sm:px-4 sm:text-base"
            disabled={currentIndex === 0}
            onClick={previousProgramItem}
            type="button"
          >
            <span aria-hidden="true">←</span> {t("previousProgramItem")}
          </button>
          <button
            className="min-h-12 rounded-lg bg-teal-600 px-1 text-sm font-semibold disabled:opacity-35 sm:px-4 sm:text-base"
            disabled={currentIndex === model.program.length - 1}
            onClick={nextProgramItem}
            type="button"
          >
            {t("nextProgramItem")}<span aria-hidden="true">{"\u00a0"}→</span>
          </button>
        </nav>
      ) : null}

      {programOpen ? (
        <div className="absolute inset-x-2 top-28 z-30 ml-auto max-h-[75dvh] max-w-md overflow-auto rounded-xl border border-slate-200 bg-white p-3 text-slate-950 shadow-2xl sm:right-4 sm:top-16">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-lg font-semibold">{t("program")}</h2>
            <button
              className="min-h-11 rounded-lg border border-slate-200 px-3 text-sm font-semibold"
              onClick={() => setProgramOpen(false)}
              type="button"
            >
              {t("close")}
            </button>
          </div>
          <ol className="mt-3 space-y-1">
            {model.program.map((item, index) => (
              <li key={item.id}>
                <button
                  aria-current={index === currentIndex ? "step" : undefined}
                  className={`flex min-h-11 w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm ${
                    index === currentIndex
                      ? "bg-teal-700 font-semibold text-white"
                      : "hover:bg-slate-100"
                  }`}
                  onClick={() => {
                    setCurrentIndex(index);
                    setProgramOpen(false);
                  }}
                  type="button"
                >
                  <span aria-hidden="true">{index === currentIndex ? "→" : index + 1}</span>
                  <span>{item.title}</span>
                  {item.isEncore || item.itemType !== "piece" ? (
                    <span className="ml-auto text-xs uppercase">
                      {t(item.isEncore
                        ? "encore"
                        : item.itemType === "song"
                          ? "songWithoutScore"
                          : "nonMusicalItem")}
                    </span>
                  ) : null}
                </button>
              </li>
            ))}
          </ol>
        </div>
      ) : null}

      {offlinePanelOpen ? (
        <div className="absolute inset-x-2 top-28 z-40 ml-auto max-h-[75dvh] max-w-md overflow-auto rounded-xl border border-slate-200 bg-white p-4 text-slate-950 shadow-2xl sm:right-4 sm:top-16">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-lg font-semibold">{t("prepareOffline")}</h2>
            <button
              className="min-h-11 rounded-lg border border-slate-200 px-3 text-sm font-semibold"
              onClick={() => setOfflinePanelOpen(false)}
              type="button"
            >
              {t("close")}
            </button>
          </div>
          <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
            <div><dt className="text-slate-500">{t("programPieces")}</dt><dd className="font-semibold">{pieceItems.length}</dd></div>
            <div><dt className="text-slate-500">{t("scoreFiles")}</dt><dd className="font-semibold">{offlineManifest.assets.length}</dd></div>
            <div className="col-span-2">
              <dt className="text-slate-500">{t("estimatedDownload")}</dt>
              <dd className="font-semibold">
                {knownDownloadSize > 0
                  ? knownSizeCount < offlineManifest.assets.length
                    ? t("estimatedSizeAtLeast", { size: formatBytes(knownDownloadSize) })
                    : formatBytes(knownDownloadSize)
                  : t("estimatedSizeUnavailable")}
              </dd>
            </div>
          </dl>
          {!offlineComplete ? (
            <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              <p className="font-semibold">{t("notFullyReady")}</p>
              <ul className="mt-2 list-disc space-y-1 pl-5">
                {offlineManifest.program
                  .filter((item) => item.itemType === "piece" && !item.score)
                  .map((item) => <li key={item.id}>{t("chooseOrMissingScore", { title: item.title })}</li>)}
              </ul>
            </div>
          ) : null}
          {offlineStatus === "stale" ? (
            <p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{t("packageStale")}</p>
          ) : null}
          {offlineStatus === "error" ? (
            <p className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-800">{t("offlinePreparationFailed")}</p>
          ) : null}
          {offlineStatus === "ready" ? (
            <p className="mt-4 rounded-lg bg-emerald-50 p-3 text-sm font-semibold text-emerald-800">{t("offlineReadyDescription")}</p>
          ) : null}
          <button
            className="mt-4 min-h-12 w-full rounded-lg bg-teal-700 px-4 font-semibold text-white disabled:opacity-50"
            disabled={!offlineComplete || offlineStatus === "downloading"}
            onClick={() => void prepareOffline()}
            type="button"
          >
            {offlineStatus === "downloading"
              ? t("preparingProgress", offlineProgress)
              : offlineStatus === "ready"
                ? t("updateOfflinePackage")
                : t("prepareOffline")}
          </button>
        </div>
      ) : null}
    </div>
  );
}

function ConcertScoreView({
  candidate,
  ensembleId,
  next,
  organizationId,
  previous,
  readOnly,
  userId,
}: Readonly<{
  candidate: ConcertScoreCandidate;
  ensembleId: string;
  next: () => void;
  organizationId: string;
  previous: () => void;
  readOnly: boolean;
  userId: string;
}>) {
  const t = useTranslations("concertMode");
  const [resolved, setResolved] = useState<ResolvedPracticeAsset | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    let current: ResolvedPracticeAsset | null = null;
    void resolvePracticeAsset(candidate.descriptor, {
      allowRemote: !readOnly && navigator.onLine,
    }).then((asset) => {
      current = asset;
      if (active) setResolved(asset);
      else asset.release();
    }).catch(() => {
      if (active) setError(true);
    });
    return () => {
      active = false;
      current?.release();
    };
  }, [candidate, readOnly]);

  if (error) {
    return <ScoreUnavailable next={next} pieceTitle={candidate.title} previous={previous} />;
  }
  if (!resolved) {
    return <p className="grid min-h-full place-items-center p-8 text-sm text-slate-600">{t("loadingScore")}</p>;
  }
  if (candidate.kind === "musicxml") {
    return (
      <div className="mx-auto max-w-7xl p-2 sm:p-3">
        <MusicXmlViewer src={resolved.url} title={candidate.title} />
      </div>
    );
  }
  return (
    <div className="h-full w-full">
      <PdfViewer
        annotationContext={{
          canEditShared: candidate.canEditSharedAnnotations,
          annotations: candidate.annotations,
          apiBaseUrl: !readOnly && navigator.onLine
            ? `/api/o/${organizationId}/e/${ensembleId}/pieces/${candidate.pieceId}/pdf-annotations`
            : null,
          organizationId,
          readOnly: readOnly || !navigator.onLine,
          userId,
        }}
        files={[{ id: candidate.fileId, signedUrl: resolved.url, title: candidate.title }]}
        performanceNavigation={{
          onNextProgramItem: next,
          onPreviousProgramItem: previous,
        }}
      />
    </div>
  );
}

function ScoreChoice({ candidates, onChoose, pieceTitle }: Readonly<{
  candidates: readonly ConcertScoreCandidate[];
  onChoose: (fileId: string) => void;
  pieceTitle: string;
}>) {
  const t = useTranslations("concertMode");
  return (
    <section className="mx-auto max-w-xl space-y-4 p-6 sm:p-10">
      <h2 className="text-2xl font-semibold">{t("chooseScore")}</h2>
      <p className="text-slate-600">{pieceTitle}</p>
      <div className="space-y-2">
        {candidates.map((candidate) => (
          <button
            className="flex min-h-14 w-full items-center justify-between rounded-xl border border-slate-300 bg-white px-4 text-left font-semibold shadow-sm"
            key={candidate.fileId}
            onClick={() => onChoose(candidate.fileId)}
            type="button"
          >
            <span>{candidate.title}</span>
            <span className="text-sm text-slate-500">
              {candidate.kind === "pdf" ? t("pdf") : t("interactiveScore")}
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

function BreakScreen({ currentIndex, model, next, previous }: Readonly<{
  currentIndex: number;
  model: ConcertModeModel;
  next: () => void;
  previous: () => void;
}>) {
  const t = useTranslations("concertMode");
  const current = model.program[currentIndex];
  const nextItem = model.program[currentIndex + 1];
  return (
    <section className="grid min-h-full place-items-center p-8 text-center">
      <div className="max-w-xl space-y-5">
        <p className="text-sm font-semibold uppercase tracking-[0.2em] text-slate-500">{t("break")}</p>
        <h2 className="text-4xl font-semibold text-slate-950">{current.title}</h2>
        {nextItem ? (
          <p className="text-slate-600">
            {t("nextLabel")}: {nextItem.title}
            {nextItem.isEncore ? <strong className="ml-2">{t("encore")}</strong> : null}
          </p>
        ) : null}
        <div className="grid grid-cols-2 gap-3 pt-4">
          <button className="min-h-14 rounded-xl border border-slate-300 bg-white font-semibold" onClick={previous} type="button">← {t("previousProgramItem")}</button>
          <button className="min-h-14 rounded-xl bg-teal-700 font-semibold text-white" onClick={next} type="button">{t("nextProgramItem")} →</button>
        </div>
      </div>
    </section>
  );
}

function ScoreUnavailable({ next, pieceTitle, previous }: Readonly<{
  next: () => void;
  pieceTitle: string;
  previous: () => void;
}>) {
  const t = useTranslations("concertMode");
  return (
    <section className="grid min-h-full place-items-center p-8 text-center">
      <div className="max-w-lg space-y-4">
        <h2 className="text-2xl font-semibold">{t("scoreUnavailable")}</h2>
        <p className="text-slate-700">{pieceTitle}</p>
        <p className="text-sm text-slate-500">{t("scoreUnavailableDescription")}</p>
        <div className="grid grid-cols-2 gap-3 pt-3">
          <button className="min-h-14 rounded-xl border border-slate-300 bg-white font-semibold" onClick={previous} type="button">← {t("previousProgramItem")}</button>
          <button className="min-h-14 rounded-xl bg-teal-700 font-semibold text-white" onClick={next} type="button">{t("nextProgramItem")} →</button>
        </div>
      </div>
    </section>
  );
}

type WakeLockSentinelLike = Readonly<{
  addEventListener: (
    type: "release",
    listener: () => void,
    options?: AddEventListenerOptions,
  ) => void;
  release: () => Promise<void>;
}>;
type WakeLockLike = Readonly<{
  request: (type: "screen") => Promise<WakeLockSentinelLike>;
}>;

function isInteractiveTarget(target: EventTarget | null) {
  return target instanceof HTMLElement && Boolean(
    target.closest("input, textarea, select, button, a, [contenteditable='true']"),
  );
}

function formatBytes(bytes: number) {
  const units = ["B", "KB", "MB", "GB"] as const;
  let value = bytes;
  let unitIndex = 0;
  while (value >= 1000 && unitIndex < units.length - 1) {
    value /= 1000;
    unitIndex += 1;
  }
  return `${value >= 10 || unitIndex === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[unitIndex]}`;
}

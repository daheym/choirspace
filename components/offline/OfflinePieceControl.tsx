"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { readOfflineAuthorization } from "@/lib/offline/authorization";
import { isOfflineAssetReady } from "@/lib/offline/asset-store";
import {
  readOfflinePackage,
  readOfflineSnapshot,
  rememberOpenedPiece,
} from "@/lib/offline/metadata-store";
import { refreshRetainedOfflinePiece, retainOfflinePiece } from "@/lib/offline/manual-piece-retention";
import { automaticDownloadsAllowed, downloadPreferenceEvent } from "@/lib/offline/download-preference";
import { removeOfflinePieceSource } from "@/lib/offline/sync-manager";
import { isOfflinePieceRefreshing, offlinePieceRefreshEvent, offlineStorageChangedEvent } from "@/lib/offline/runtime-events";
import {
  offlinePackageKey,
  type OfflinePiecePackageManifest,
  type OfflinePiecePackageRecord,
} from "@/lib/offline/types";

export function OfflinePieceControl({
  manifest,
  rememberOpened = true,
}: {
  manifest: OfflinePiecePackageManifest;
  rememberOpened?: boolean;
}) {
  const t = useTranslations("offline.pieceControl");
  const packageKey = offlinePackageKey({
    ...manifest,
    pieceId: manifest.piece.id,
  });
  const [local, setLocal] = useState<{
    savingPaused: boolean;
    activePiece: boolean;
    needsVerification: boolean;
    availableFiles: number;
    complete: boolean;
    record: OfflinePiecePackageRecord | null;
    refreshing: boolean;
  } | null>(null);
  const [operation, setOperation] = useState<"save" | "remove" | null>(null);
  const busy = operation !== null || Boolean(local?.refreshing);
  const [progress, setProgress] = useState({ completed: 0, total: manifest.assets.length });
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    let revision = 0;
    async function refresh() {
      const request = ++revision;
      try {
        const [stored, snapshot, authorization, allowed] = await Promise.all([
          readOfflinePackage(packageKey),
          rememberOpened ? Promise.resolve(null) : readOfflineSnapshot(manifest),
          readOfflineAuthorization(manifest),
          automaticDownloadsAllowed(manifest),
        ]);
        const needsVerification = Boolean(stored && (authorization.status !== "valid" ||
          stored.authorizationValidatedAt !== authorization.grant.lastOnlineVerifiedAt));
        // A successful save may have refreshed files after this page was loaded.
        const currentManifest = stored && (stored.sources.includes("manual") || stored.manifest.generatedAt >= manifest.generatedAt)
          ? stored.manifest : manifest;
        const ready = await Promise.all(currentManifest.assets.map(isOfflineAssetReady));
        if (active && request === revision) {
          if (stored?.status === "ready" && !stored.error) setError(false);
          setLocal({
            savingPaused: !allowed,
            needsVerification,
            activePiece: rememberOpened ? manifest.piece.status === "in_progress"
              : Boolean(snapshot?.data.pieces.some((piece) =>
                piece.id === manifest.piece.id && piece.ensembleIds.includes(manifest.ensembleId))),
            availableFiles: ready.filter(Boolean).length,
            complete: ready.every(Boolean) && (ready.length > 0 || stored?.status === "ready"),
            record: stored,
            refreshing: isOfflinePieceRefreshing(packageKey),
          });
        }
      } catch {
        if (active && request === revision) setError(true);
      }
    }
    // The offline viewer may receive a filtered, partial manifest. It must not
    // overwrite the complete package metadata used to check manual retention.
    void (rememberOpened ? rememberOpenedPiece(manifest) : Promise.resolve()).then(refresh).catch(() => {
      if (active) setError(true);
    });
    window.addEventListener(offlineStorageChangedEvent, refresh);
    window.addEventListener(downloadPreferenceEvent, refresh);
    window.addEventListener(offlinePieceRefreshEvent, refresh);
    window.addEventListener("focus", refresh);
    return () => {
      active = false;
      window.removeEventListener(offlineStorageChangedEvent, refresh);
      window.removeEventListener(downloadPreferenceEvent, refresh);
      window.removeEventListener(offlinePieceRefreshEvent, refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [manifest, packageKey, rememberOpened]);

  useEffect(() => {
    // Storage notifications only reread local state. Retry maintenance on a
    // new page manifest or network/lifecycle opportunity, never in an error loop.
    const maintain = () => void refreshRetainedOfflinePiece(manifest).catch(() => undefined);
    const whenVisible = () => { if (document.visibilityState === "visible") maintain(); };
    if (rememberOpened) maintain();
    window.addEventListener("online", maintain);
    window.addEventListener("focus", maintain);
    window.addEventListener("pageshow", maintain);
    document.addEventListener("visibilitychange", whenVisible);
    return () => {
      window.removeEventListener("online", maintain);
      window.removeEventListener("focus", maintain);
      window.removeEventListener("pageshow", maintain);
      document.removeEventListener("visibilitychange", whenVisible);
    };
  }, [manifest, rememberOpened]);

  async function keepOnDevice() {
    setOperation("save");
    setError(false);
    try {
      const next = await retainOfflinePiece({
        manifest,
        onProgress: (completed, total) => setProgress({ completed, total }),
      });
      setLocal((current) => current ? {
        ...current, record: next, needsVerification: false, complete: true, availableFiles: next.manifest.assets.length,
      } : current);
    } catch {
      setError(true);
    } finally {
      setOperation(null);
    }
  }

  async function stopKeeping() {
    setOperation("remove");
    setError(false);
    try {
      await removeOfflinePieceSource(packageKey, "manual");
      const stored = await readOfflinePackage(packageKey);
      const currentManifest = stored && stored.manifest.generatedAt >= manifest.generatedAt
        ? stored.manifest : manifest;
      const ready = await Promise.all(currentManifest.assets.map(isOfflineAssetReady));
      setLocal((current) => current ? {
        ...current, record: stored, availableFiles: ready.filter(Boolean).length,
        complete: ready.every(Boolean) && (ready.length > 0 || stored?.status === "ready"),
      } : current);
    } catch {
      setError(true);
    } finally {
      setOperation(null);
    }
  }

  if (!local && !error) return null;
  const manuallySaved = local?.record?.sources.includes("manual") ?? false;
  const recovery = manuallySaved && Boolean(local?.record?.error || local?.needsVerification || !local?.complete) && !local?.refreshing;
  // The active-piece snapshot only selects in_progress pieces with an active
  // Ensemble association. Current member pages require that same association.
  const automaticallyRetained = local?.activePiece && !local.savingPaused;
  const pending = automaticallyRetained && (local.needsVerification || !local.complete || Boolean(local.record?.error));
  const showActions = !automaticallyRetained || manuallySaved || pending;
  const status = operation
    ? operation === "remove" ? t("changing")
      : t("downloading", { completed: progress.completed, total: progress.total })
    : error
      ? t("error")
      : local?.needsVerification
        ? t("verify")
        : manuallySaved
        ? local?.complete ? t("saved") : null
        : pending ? t("pending")
        : automaticallyRetained && local?.complete
          ? t("availableOffline")
          : null;

  return (
    <div
      className={status || showActions
        ? "flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600"
        : "hidden"}
      data-testid="offline-piece-control"
      hidden={!status && !showActions}
    >
      {status ? <p aria-live="polite" data-testid="offline-piece-status">{status}</p> : null}
      {operation === "save" ? (
        <progress
          aria-label={status ?? undefined}
          className="h-2 w-24 accent-teal-700"
          max={Math.max(progress.total, 1)}
          value={progress.completed}
        />
      ) : null}
      {showActions ? (
        <>
          <button
            className="min-h-11 rounded-lg px-2 py-2 text-xs font-medium text-slate-700 underline underline-offset-4 hover:bg-[var(--workspace-surface-muted)] focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
            disabled={busy || !local}
            data-testid="offline-piece-primary-action"
            onClick={manuallySaved && !recovery ? stopKeeping : keepOnDevice}
            type="button"
          >
            {recovery ? t("update") : manuallySaved ? t("stopKeeping")
              : local?.needsVerification || !local?.complete ? t("save") : t("keep")}
          </button>
          {recovery ? (
            <button
              className="min-h-11 rounded-lg px-2 py-2 text-xs font-medium text-slate-700 underline underline-offset-4 hover:bg-[var(--workspace-surface-muted)] focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50"
              disabled={busy}
              onClick={stopKeeping}
              type="button"
            >
              {t("stopKeeping")}
            </button>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

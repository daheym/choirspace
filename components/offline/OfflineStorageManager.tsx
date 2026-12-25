"use client";

import { useCallback, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { clearOfflineDataFromProfile, calculateOfflineAssetUsage } from "@/lib/offline/cleanup";
import {
  listOfflinePackages,
  listOfflineConcertPackages,
  readOfflineSnapshot,
} from "@/lib/offline/metadata-store";
import { isOfflineSavingPaused } from "@/lib/offline/storage-pause";
import { isOfflineAssetReady } from "@/lib/offline/asset-store";
import { isOfflineConcertReady } from "@/lib/offline/concert-package";
import { loadProfileConcertPreparation } from "@/lib/actions/prepare-profile-concert";
import type { ConcertModeLoadResult } from "@/lib/concerts/concert-mode-server";
import { ProfileConcertPreparation } from "@/components/offline/ProfileConcertPreparation";
import { formatOfflineBytes } from "@/lib/offline/format-bytes";
import {
  automaticOfflineSyncProgressEvent,
  readAutomaticOfflineSyncProgress,
  type AutomaticOfflineSyncProgress,
} from "@/lib/offline/runtime-events";
import { retainOfflinePiece } from "@/lib/offline/manual-piece-retention";
import { removeOfflinePiecePackage } from "@/lib/offline/sync-manager";
import { dataSaver, readDownloadPreference, requestDownloadCheck, setDownloadPreference, type DownloadPreference } from "@/lib/offline/download-preference";
import { offlinePackageKey, type OfflinePiecePackageRecord } from "@/lib/offline/types";
import type { OfflinePartition } from "@/lib/pwa";

type StorageView = Readonly<{
  concerts: readonly {
    key: string;
    title: string;
    ensembleName: string | null;
    ready: boolean;
    concertId: string;
    ensembleId?: string;
  }[];
  appUsage: number;
  deviceQuota: number | null;
  deviceUsage: number | null;
  packages: readonly { record: OfflinePiecePackageRecord; complete: boolean }[];
  preference: DownloadPreference;
  savingData: boolean;
  verified: string | null;
  eligible: number;
  prepared: number;
  persistent: boolean | undefined;
  savingPaused: boolean;
}>;

export function OfflineStorageManager({
  enabled,
  partition,
  availableConcerts,
}: {
  enabled: boolean;
  partition: OfflinePartition;
  availableConcerts: readonly { id: string; title: string }[];
}) {
  const t = useTranslations("offline.storage");
  const locale = useLocale();
  const { membershipId, organizationId, userId } = partition;
  const [view, setView] = useState<StorageView | null>(null);
  const [busy, setBusy] = useState(false);
  const [persistenceDeclined, setPersistenceDeclined] = useState(false);
  const [preparation, setPreparation] = useState<ConcertModeLoadResult>(null);
  const [error, setError] = useState(false);
  const [syncProgress, setSyncProgress] =
    useState<AutomaticOfflineSyncProgress | null>(() =>
      typeof window === "undefined"
        ? null
        : readAutomaticOfflineSyncProgress({
            membershipId,
            organizationId,
            userId,
          }),
    );

  const loadView = useCallback(async (): Promise<StorageView> => {
    const [persistent, packages, appUsage, estimate, snapshot, savedConcerts, preference] = await Promise.all([
      navigator.storage?.persisted?.().catch(() => undefined),
      listOfflinePackages(partition.userId),
      calculateOfflineAssetUsage(userId, { userId, organizationId, membershipId }),
      navigator.storage?.estimate?.().catch((): StorageEstimate => ({})) ?? Promise.resolve<StorageEstimate>({}),
      readOfflineSnapshot({
        membershipId: partition.membershipId,
        organizationId: partition.organizationId,
        userId: partition.userId,
      }),
      listOfflineConcertPackages(partition.userId),
      readDownloadPreference({ userId, organizationId, membershipId }),
    ]);
    const verified = snapshot?.authority.validatedAt ?? null;
    const eligible = new Set(snapshot?.data.pieces.filter(piece => piece.status === "in_progress")
      .flatMap(piece => piece.ensembleIds.map(ensembleId => offlinePackageKey({
        userId, organizationId, membershipId, pieceId: piece.id, ensembleId,
      }))));
    const scoped = packages.filter(record =>
      record.organizationId === organizationId && record.membershipId === membershipId);
    const checked = [];
    // Bound file probes to one package at a time, away from render/progress ticks.
    for (const record of scoped) {
      const complete = !!verified && record.authorizationValidatedAt === verified &&
        record.status === "ready" && !record.error &&
        (await Promise.all(record.manifest.assets.map(isOfflineAssetReady))).every(Boolean);
      checked.push({ record, complete });
    }
    const scopedConcerts = savedConcerts.filter((record) =>
      record.organizationId === partition.organizationId &&
      record.membershipId === partition.membershipId,
    );
    const concerts: StorageView["concerts"][number][] = await Promise.all(scopedConcerts.map(async (record) => ({
      key: record.packageKey,
      title: record.concertTitle,
      ensembleName: record.manifest.ensemble.name,
      ready: !!verified && record.authorizationValidatedAt === verified && record.status === "ready" &&
        isOfflineConcertReady(record.manifest) &&
        (await Promise.all(record.manifest.assets.map(isOfflineAssetReady))).every(Boolean),
      concertId: record.concertId,
      ensembleId: record.ensembleId,
    })));
    for (const concert of availableConcerts) {
      if (scopedConcerts.some((record) => record.concertId === concert.id)) continue;
      concerts.push({
        key: concert.id,
        title: concert.title,
        ensembleName: null,
        ready: false,
        concertId: concert.id,
      });
    }
    return {
      concerts,
      appUsage,
      deviceQuota: estimate.quota ?? null,
      deviceUsage: estimate.usage ?? null,
      packages: checked,
      preference,
      savingData: dataSaver(),
      verified,
      eligible: eligible.size,
      prepared: checked.filter(item => item.complete && eligible.has(item.record.packageKey)).length,
      persistent,
      savingPaused: isOfflineSavingPaused({
        membershipId: partition.membershipId,
        organizationId: partition.organizationId,
        userId: partition.userId,
      }),
    };
  }, [availableConcerts, partition.membershipId, partition.organizationId, partition.userId, membershipId, organizationId, userId]);

  useEffect(() => {
    let active = true;
    const refresh = () => void loadView().then(
      (nextView) => {
        if (active) setView(nextView);
      },
      () => {
        if (active) setError(true);
      },
    );
    refresh();
    window.addEventListener("pageshow", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      active = false;
      window.removeEventListener("pageshow", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [loadView]);

  useEffect(() => {
    const matchesPartition = (progress: AutomaticOfflineSyncProgress) =>
      progress.membershipId === membershipId &&
      progress.organizationId === organizationId &&
      progress.userId === userId;
    const onProgress = (event: Event) => {
      const progress = (event as CustomEvent<AutomaticOfflineSyncProgress>).detail;
      if (!matchesPartition(progress)) return;
      setSyncProgress(progress.status === "complete" ? null : progress);
      if (progress.status !== "running") {
        void loadView().then(setView).catch(() => setError(true));
      }
    };

    window.addEventListener(automaticOfflineSyncProgressEvent, onProgress);
    return () => {
      window.removeEventListener(automaticOfflineSyncProgressEvent, onProgress);
    };
  }, [
    loadView,
    membershipId,
    organizationId,
    userId,
  ]);

  if (!enabled) return null;

  async function run(operation: () => Promise<void>) {
    setBusy(true);
    setError(false);
    try {
      await operation();
      setView(await loadView());
    } catch {
      setError(true);
      try {
        setView(await loadView());
      } catch {
        // Keep the last rendered view; the existing error state remains visible.
      }
    } finally {
      setBusy(false);
    }
  }

  const action = "min-h-11 px-2 font-semibold text-teal-800 underline underline-offset-4 disabled:opacity-50";
  function change(next: DownloadPreference) {
    // Update the controlled radio immediately. On write failure run() reloads
    // the persisted choice and surfaces an error.
    if (view) setView({ ...view, preference: next });
    return run(async () => {
      await setDownloadPreference(partition, next);
      if (view?.savingPaused) window.location.reload();
    });
  }

  return (
    <section className="overflow-hidden rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] shadow-[var(--workspace-shadow)]">
      <div className="border-b border-[var(--workspace-border)] px-4 py-4 sm:px-5">
        <h2 className="font-semibold text-slate-950">{t("title")}</h2>
        <p className="mt-1 text-sm leading-6 text-slate-600">{t("description")}</p>
      </div>
      <div className="space-y-4 p-4 sm:p-5">
        <div className="rounded-lg bg-[var(--workspace-surface-muted)] p-3 text-sm text-slate-700">
          {view && <>
            <fieldset disabled={busy} className="mb-2">
              <legend className="font-semibold">{t("mode")}</legend>
              {(["automatic", "manual"] as const).map(mode => (
                <label key={mode} className="flex min-h-11 items-center gap-2">
                  <input type="radio" name="download-mode" checked={view.preference.mode === mode}
                    onChange={() => void change({ mode, paused: false })} />
                  {t(mode)}
                </label>
              ))}
            </fieldset>
            {!view.savingPaused && <p role="status">{view.preference.mode === "manual" ? t("manualHelp")
              : view.preference.paused ? t("savingPaused") : view.savingData ? t("dataSaver") : t("automaticHelp")}</p>}
            {view.preference.mode === "automatic" && !view.savingPaused &&
              <button type="button" className={action} disabled={busy}
                onClick={() => void change({ ...view.preference, paused: !view.preference.paused })}>
                {t(view.preference.paused ? "resume" : "pause")}
              </button>}
            <button type="button" className={action} disabled={busy || view.savingPaused}
              onClick={() => requestDownloadCheck(partition)}>{t("check")}</button>
            <p className="mt-2">{view.verified ? t("verified", { time: new Date(view.verified).toLocaleString(locale) }) : t("unverified")}</p>
            {view.verified && <p>{t("summary", { eligible: view.eligible, prepared: view.prepared,
              missing: view.eligible - view.prepared })}</p>}
            <p>{t("appUsage", { size: formatOfflineBytes(view.appUsage, locale) })}</p>
            {view.packages.length > 0 && <details className="mt-2">
              <summary className="cursor-pointer py-3 font-semibold">{t("manage", { count: view.packages.length })}</summary>
              <p>{t("removeHelp")}</p>
              <ul className="divide-y divide-slate-300">{view.packages.map(({ record, complete }) =>
                <li key={record.packageKey} className="py-2">
                  <p className="break-words">{record.pieceTitle} · {t(complete ? "complete" : record.error ? "failed" : "needsUpdate")}</p>
                  {!complete && <button className={action} type="button" disabled={busy}
                    onClick={() => void run(async () => { await retainOfflinePiece({ manifest: record.manifest }); })}>{t("retry")}</button>}
                  <button className={action} type="button" disabled={busy}
                    onClick={() => { if (window.confirm(t("removePiece", { title: record.pieceTitle })))
                      void run(() => removeOfflinePiecePackage(record.packageKey)); }}>{t("remove")}</button>
                </li>)}</ul>
            </details>}
          </>}
          {view && view.deviceUsage !== null && view.deviceQuota !== null ? (
            <p className="mt-1">
              {t("deviceUsage", {
                quota: formatOfflineBytes(view.deviceQuota, locale),
                usage: formatOfflineBytes(view.deviceUsage, locale),
              })}
            </p>
          ) : null}
          {view?.persistent === true ? (
            <p className="mt-2 text-teal-800" role="status">{t("persistenceGranted")}</p>
          ) : view?.persistent === false && typeof navigator.storage?.persist === "function" ? (
            <>
              <p className="mt-2">{t("persistenceNotGranted")}</p>
              <button
                type="button"
                className="min-h-11 font-medium text-teal-800 underline underline-offset-4 disabled:opacity-50"
                disabled={busy}
                onClick={() => void run(async () => {
                  const granted = await navigator.storage.persist();
                  setPersistenceDeclined(!granted);
                })}
              >
                {t("requestPersistence")}
              </button>
              {persistenceDeclined ? <p role="status">{t("persistenceDeclined")}</p> : null}
            </>
          ) : null}
        </div>

        {syncProgress?.status === "error" ? (
          <p className="rounded-lg border border-amber-500 p-3 text-sm" role="status">
            {syncProgress.failedPieces
              ? t("incomplete", { failed: syncProgress.failedPieces, total: syncProgress.totalPieces })
              : t("error")}
          </p>
        ) : syncProgress ? (
          <div
            aria-live="polite"
            className="rounded-lg border border-teal-200 bg-teal-50 p-3 text-sm text-teal-950"
            role="status"
          >
            <p className="font-semibold">
              {syncProgress.totalPieces > 0
                ? t("syncProgress", {
                    completed: syncProgress.completedPieces,
                    total: syncProgress.totalPieces,
                  })
                : t("syncStarting")}
            </p>
            {syncProgress.currentPieceTitle ? (
              <p className="mt-1 truncate text-xs text-teal-800">
                {syncProgress.totalAssets > 0
                  ? t("syncProgressCurrentFile", {
                      completed: syncProgress.completedAssets,
                      title: syncProgress.currentPieceTitle,
                      total: syncProgress.totalAssets,
                    })
                  : t("syncProgressCurrent", {
                      title: syncProgress.currentPieceTitle,
                    })}
              </p>
            ) : null}
            {syncProgress.totalPieces > 0 ? (
              <progress
                aria-label={t("syncProgressLabel")}
                className="mt-2 h-2 w-full accent-teal-700"
                max={syncProgress.totalPieces}
                value={automaticProgressValue(syncProgress)}
              />
            ) : (
              <progress
                aria-label={t("syncProgressLabel")}
                className="mt-2 h-2 w-full accent-teal-700"
              />
            )}
          </div>
        ) : null}

        <section aria-labelledby="profile-offline-concerts" className="space-y-3 border-t border-[var(--workspace-border)] pt-4">
          <div>
            <h3 id="profile-offline-concerts" className="font-semibold text-[var(--workspace-text)]">{t("concerts.title")}</h3>
            <p className="mt-1 text-sm text-[var(--workspace-text-muted)]">{t("concerts.description")}</p>
          </div>
          {view && view.concerts.length > 0 ? (
            <ul className="divide-y divide-[var(--workspace-border)]">
              {view.concerts.map((concert) => (
                <li key={concert.key} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="break-words font-semibold text-[var(--workspace-text)]">{concert.title}</p>
                    {concert.ensembleName ? <p className="text-sm text-[var(--workspace-text-muted)]">{concert.ensembleName}</p> : null}
                    <p className={`mt-1 text-sm ${concert.ready ? "text-[var(--workspace-accent-text)]" : "text-[var(--workspace-text-muted)]"}`}>
                      {t(concert.ready ? "concerts.saved" : "concerts.notReady")}
                    </p>
                  </div>
                  <button type="button" disabled={busy} className="inline-flex min-h-11 items-center rounded-lg border border-[var(--workspace-border)] px-3 py-2 text-sm font-semibold text-[var(--workspace-accent-text)] hover:bg-[var(--workspace-surface-muted)] disabled:opacity-50" onClick={() => void run(async () => {
                    setPreparation(null);
                    setPreparation(await loadProfileConcertPreparation(organizationId, concert.concertId, concert.ensembleId));
                  })}>
                    {t(concert.ready ? "concerts.review" : "concerts.prepare")}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          {view && view.concerts.length === 0 ? <p className="text-sm text-[var(--workspace-text-muted)]">{t("concerts.empty")}</p> : null}
          {preparation?.kind === "choose_ensemble" ? (
            <div className="space-y-2">
              <p className="font-semibold">{preparation.concert.title}</p>
              <p className="text-sm">{t("concerts.chooseEnsemble")}</p>
              {preparation.ensembles.map((ensemble) => <button key={ensemble.id} type="button" disabled={busy} className="mr-2 min-h-11 rounded-lg border border-[var(--workspace-border)] px-3 py-2 disabled:opacity-50" onClick={() => void run(async () => {
                setPreparation(await loadProfileConcertPreparation(organizationId, preparation.concert.id, ensemble.id));
              })}>{ensemble.name}</button>)}
            </div>
          ) : null}
          {preparation?.kind === "ready" ? <ProfileConcertPreparation
            key={`${preparation.model.concert.id}:${preparation.model.ensemble.id}:${preparation.model.generatedAt}`}
            model={preparation.model}
            onBusyChange={setBusy}
            onSaved={async () => setView(await loadView())}
            onClose={() => setPreparation(null)}
          /> : null}
        </section>

        <button
          className="min-h-11 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm font-semibold text-red-800 disabled:opacity-50"
          disabled={busy || !view}
          onClick={() => void run(async () => {
            if (!window.confirm(t("clearAll") + "? " + t("removeHelp"))) return;
            await clearOfflineDataFromProfile(partition);
            setPreparation(null);
          })}
          type="button"
        >
          {t("clearAll")}
        </button>
        {view?.savingPaused ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-700">
            <p role="status">{t("savingPaused")}</p>
            <button
              className="min-h-11 font-semibold underline underline-offset-4 disabled:opacity-50"
              disabled={busy}
              onClick={() => void change({ ...view.preference, paused: false })}
              type="button"
            >
              {view.preference.mode === "automatic" ? t("reloadToResume") : t("reload")}
            </button>
          </div>
        ) : null}
        {busy ? <p aria-live="polite" className="text-sm text-slate-600">{t("working")}</p> : null}
        {error ? <p role="alert" className="text-sm text-red-700">{t("error")}</p> : null}
      </div>
    </section>
  );
}

function automaticProgressValue(progress: AutomaticOfflineSyncProgress) {
  if (progress.totalPieces === 0) return 0;
  const assetFraction = progress.totalAssets > 0
    ? progress.completedAssets / progress.totalAssets
    : 0;
  return Math.min(progress.totalPieces, progress.completedPieces + assetFraction);
}

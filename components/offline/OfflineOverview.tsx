"use client";

import { OfflineNavigation } from "@/components/offline/OfflineNavigation";
import { useCallback, useEffect, useState } from "react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { automaticOfflineSyncProgressEvent, offlineStorageChangedEvent, type AutomaticOfflineSyncProgress } from "@/lib/offline/runtime-events";
import { listOfflineConcertPackages, listOfflinePackages, readOfflineSnapshot } from "@/lib/offline/metadata-store";
import { formatOfflineBytes } from "@/lib/offline/format-bytes";
import { removeOfflinePiecePackage } from "@/lib/offline/sync-manager";
import { renderableOfflinePiecePackages } from "@/lib/offline/renderable-piece-packages";
import type { OfflineConcertPackageRecord, OfflinePiecePackageRecord } from "@/lib/offline/types";
import type { OfflineChoirData, OfflinePartition } from "@/lib/pwa";

type OverviewData = {
  data: OfflineChoirData | null;
  packages: readonly OfflinePiecePackageRecord[];
  concertPackages: readonly OfflineConcertPackageRecord[];
};

export function OfflineOverview({ partition, ...initial }: OverviewData & { partition: OfflinePartition }) {
  const t = useTranslations("offline");
  const pieces = useTranslations("pieces");
  const locale = useLocale();
  const format = useFormatter();
  const [view, setView] = useState(initial);
  const [busyPackageKey, setBusyPackageKey] = useState<string | null>(null);
  const [removeError, setRemoveError] = useState(false);
  const { membershipId, organizationId, userId } = partition;
  const refresh = useCallback(async () => {
    const scope = { membershipId, organizationId, userId };
    const [snapshot, packages, concertPackages] = await Promise.all([
      readOfflineSnapshot(scope), listOfflinePackages(userId), listOfflineConcertPackages(userId),
    ]);
    const ready = (record: OfflinePartition & { status: string }) =>
      snapshot !== null && record.userId === userId && record.organizationId === organizationId &&
      record.membershipId === membershipId && record.status === "ready";
    setView({ data: snapshot?.data ?? null,
      packages: snapshot ? await renderableOfflinePiecePackages(packages.filter((record) =>
        record.userId === userId && record.organizationId === organizationId && record.membershipId === membershipId), userId) : [],
      concertPackages: concertPackages.filter(ready) });
  }, [membershipId, organizationId, userId]);
  const removePackage = useCallback(async (packageKey: string) => {
    setBusyPackageKey(packageKey);
    setRemoveError(false);
    try {
      await removeOfflinePiecePackage(packageKey);
      await refresh();
    } catch {
      setRemoveError(true);
    } finally {
      setBusyPackageKey(null);
    }
  }, [refresh]);
  useEffect(() => {
    const onProgress = (event: Event) => {
      const progress = (event as CustomEvent<AutomaticOfflineSyncProgress>).detail;
      if (progress.status === "running" || progress.membershipId !== membershipId ||
        progress.organizationId !== organizationId || progress.userId !== userId) return;
      void refresh().catch(() => undefined);
    };
    const onStorageChanged = () => void refresh().catch(() => undefined);
    window.addEventListener(automaticOfflineSyncProgressEvent, onProgress);
    window.addEventListener(offlineStorageChangedEvent, onStorageChanged);
    return () => {
      window.removeEventListener(automaticOfflineSyncProgressEvent, onProgress);
      window.removeEventListener(offlineStorageChangedEvent, onStorageChanged);
    };
  }, [membershipId, organizationId, refresh, userId]);
  const { data, packages } = view;

  return (
    <div className="space-y-6">
      <OfflineNavigation organizationId={organizationId} active="pieces" />
      <section className="space-y-3" aria-labelledby="offline-overview-title">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-xl font-semibold text-[var(--workspace-text)]" id="offline-overview-title">{t("overview.available")}</h2>
          {data ? <p className="text-xs text-[var(--workspace-text-muted)]">{t("overview.updated", { date: format.dateTime(new Date(data.generatedAt), { dateStyle: "medium", timeStyle: "short" }) })}</p> : null}
        </div>
      </section>

      <section className="space-y-3" aria-labelledby="offline-pieces-title">
        <h2 className="text-xl font-semibold text-[var(--workspace-text)]" id="offline-pieces-title">{t("savedPieces")}</h2>
        {packages.length > 0 ? (
          <ul className="grid gap-4 sm:grid-cols-2">
            {packages.map((record) => {
              const { manifest } = record;
              const capabilities = [
                manifest.assets.some((asset) => asset.assetType === "pdf") ? "pdf" : null,
                manifest.assets.some((asset) => asset.assetType === "musicxml") ? "interactiveScores" : null,
                manifest.assets.some((asset) => asset.assetType === "audio" && !asset.logicalGroupId) ? "playbacks" : null,
                manifest.mixerSets.length > 0 ? "mixer" : null,
                manifest.annotations?.length ? "markings" : null,
                manifest.piece.practiceNote ? "practiceNotes" : null,
              ].filter((key) => key !== null);
              return (
                <li className="rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-4 shadow-[var(--workspace-shadow)] sm:p-5" key={record.packageKey}>
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-[var(--workspace-accent-text)]">{t("storage.statuses.ready", { size: formatOfflineBytes(record.size, locale) })}</p>
                      <a className="mt-1 inline-flex min-h-11 items-center [overflow-wrap:anywhere] text-lg font-semibold text-[var(--workspace-text)] hover:underline" href={`/o/${record.organizationId}/e/${record.ensembleId}/pieces/${manifest.piece.slug}`}>{record.pieceTitle}</a>
                      {manifest.piece.composer ? <p className="text-sm text-[var(--workspace-text-muted)]">{manifest.piece.composer}</p> : null}
                    </div>
                    <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
                      <a
                        className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--workspace-border)] bg-[var(--workspace-accent-soft)] px-3 py-2 text-sm font-semibold text-[var(--workspace-accent-text)] hover:bg-[var(--workspace-surface-muted)]"
                        href={`/o/${record.organizationId}/e/${record.ensembleId}/pieces/${manifest.piece.slug}`}
                      >
                        {pieces("open")}
                      </a>
                      <button
                        aria-label={t("storage.removePiece", { title: record.pieceTitle })}
                        className="min-h-11 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm font-semibold text-red-800 disabled:opacity-50"
                        disabled={busyPackageKey !== null}
                        onClick={() => void removePackage(record.packageKey)}
                        type="button"
                      >
                        {t("storage.remove")}
                      </button>
                    </div>
                  </div>
                  {capabilities.length > 0 ? <ul className="mt-3 flex flex-wrap gap-2">{capabilities.map((key) => (
                    <li className="rounded-md bg-[var(--workspace-accent-soft)] px-2 py-1 text-xs font-semibold text-[var(--workspace-accent-text)]" key={key}><span aria-hidden="true">✓ </span>{t(`overview.assets.${key}`)}</li>
                  ))}</ul> : <p className="mt-2 text-sm text-[var(--workspace-text-muted)]">{t("savedPiece.noFiles")}</p>}
                </li>
              );
            })}
          </ul>
        ) : <p className="rounded-xl border border-dashed border-[var(--workspace-border)] p-5 text-sm leading-6 text-[var(--workspace-text-muted)]">{t("overview.emptyPieces")}</p>}
        {busyPackageKey ? <p aria-live="polite" className="text-sm text-[var(--workspace-text-muted)]">{t("storage.working")}</p> : null}
        {removeError ? <p role="alert" className="text-sm text-[var(--danger-text)]">{t("storage.error")}</p> : null}
      </section>

      <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900">{t("overview.onlineOnly")}</p>
    </div>
  );
}

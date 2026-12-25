"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { ConcertModeModel } from "@/lib/concerts/concert-mode-server";
import { buildOfflineConcertManifest } from "@/lib/concerts/offline-manifest";
import { isOfflineConcertReady } from "@/lib/offline/concert-package";
import { syncOfflineConcertPackage } from "@/lib/offline/concert-sync";
import { verifyOfflinePartition } from "@/lib/offline/verification";
import { storeOfflineSnapshot } from "@/lib/offline/metadata-store";
import { formatOfflineBytes } from "@/lib/offline/format-bytes";

export function ProfileConcertPreparation({ model, onBusyChange, onSaved, onClose }: {
  model: ConcertModeModel;
  onBusyChange: (busy: boolean) => void;
  onSaved: () => Promise<void>;
  onClose: () => void;
}) {
  const t = useTranslations("concertMode");
  const locale = useLocale();
  const [choices, setChoices] = useState<Record<string, string>>(() => Object.fromEntries(
    model.program.flatMap((item) => item.piece?.resolvedCandidateId ? [[item.piece.pieceId, item.piece.resolvedCandidateId]] : []),
  ));
  const [status, setStatus] = useState<"idle" | "saving" | "ready" | "error">("idle");
  const [progress, setProgress] = useState({ completed: 0, total: 0 });
  const manifest = buildOfflineConcertManifest(model, choices);
  const pieces = [...new Map(model.program.flatMap((item) => item.piece ? [[item.piece.pieceId, item.piece] as const] : [])).values()];
  const size = manifest.assets.reduce((total, asset) => total + (asset.expectedSize ?? 0), 0);
  const saving = status === "saving";

  async function save() {
    setStatus("saving");
    onBusyChange(true);
    try {
      // Clearing local data removes authority too; obtain a fresh grant before saving.
      const verification = await verifyOfflinePartition(model);
      if (verification.kind !== "verified") throw new Error("offline_authorization_unavailable");
      await storeOfflineSnapshot(verification.envelope, model, { explicitSave: true });
      await syncOfflineConcertPackage({ manifest, onProgress: (completed, total) => setProgress({ completed, total }) });
      await onSaved();
      setStatus("ready");
    } catch {
      setStatus("error");
    } finally {
      onBusyChange(false);
    }
  }

  return (
    <div className="space-y-4 rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface-muted)] p-4">
      <h4 className="font-semibold">{model.concert.title} · {model.ensemble.name}</h4>
      {pieces.map((piece) => (
        <label key={piece.pieceId} className="block space-y-1 text-sm">
          <span className="font-semibold">{piece.title}</span>
          <select className="min-h-11 w-full rounded-lg border border-[var(--workspace-border)] bg-[var(--workspace-surface)] px-3" disabled={saving || piece.candidates.length === 0} value={choices[piece.pieceId] ?? ""} onChange={(event) => {
            setChoices({ ...choices, [piece.pieceId]: event.target.value });
            setStatus("idle");
          }}>
            <option value="">{t("chooseOrMissingScore", { title: piece.title })}</option>
            {piece.candidates.map((score) => <option key={score.fileId} value={score.fileId}>{score.title}</option>)}
          </select>
        </label>
      ))}
      {!isOfflineConcertReady(manifest) ? <p className="text-sm">{t("notFullyReady")}</p> : null}
      <p className="text-sm">{t("estimatedDownload")}: {size > 0
        ? manifest.assets.some((asset) => asset.expectedSize === null)
          ? t("estimatedSizeAtLeast", { size: formatOfflineBytes(size, locale) })
          : formatOfflineBytes(size, locale)
        : t("estimatedSizeUnavailable")}</p>
      {status === "error" ? <p role="alert">{t("offlinePreparationFailed")}</p> : null}
      {status === "ready" ? <p role="status">{t("offlineReadyDescription")}</p> : null}
      {saving ? <p role="status">{t("preparingProgress", progress)}</p> : null}
      <div className="flex flex-wrap gap-2">
        <button className="min-h-11 rounded-lg bg-teal-700 px-4 py-2 font-semibold text-white disabled:opacity-50" type="button" disabled={saving || !isOfflineConcertReady(manifest)} onClick={() => void save()}>{t(status === "ready" ? "updateOfflinePackage" : "prepareOffline")}</button>
        <button className="min-h-11 rounded-lg border border-[var(--workspace-border)] px-4 py-2" type="button" disabled={saving} onClick={onClose}>{t("close")}</button>
      </div>
    </div>
  );
}

"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { isOfflineAssetReady } from "@/lib/offline/asset-store";
import { readOfflineAuthorization } from "@/lib/offline/authorization";
import type { OfflinePiecePackageManifest, OfflinePiecePackageRecord } from "@/lib/offline/types";
import type { OfflineChoirData, OfflinePartition } from "@/lib/pwa";
import { memberPracticeManifest, offlineSessionCandidates } from "@/lib/practice/session-offline";
import { readSessionPosition, sessionQuery, SESSION_DEFAULTS, type PracticeSessionItem, type SessionPosition } from "@/lib/practice/session";
import { OfflineSavedPiece } from "@/components/offline/OfflineSavedPiece";
import { OfflinePracticeAssignment } from "@/components/offline/OfflinePracticeAssignment";
import { GuidedPracticeStart } from "./GuidedPracticeStart";
import { PracticeSessionShell } from "./PracticeSessionShell";

export function OfflineGuidedPractice({ data, packages, partition, ensembleId }: {
  data: OfflineChoirData; packages: readonly OfflinePiecePackageRecord[]; partition: OfflinePartition; ensembleId: string;
}) {
  const t = useTranslations("guidedPractice");
  const [manifests, setManifests] = useState<OfflinePiecePackageManifest[] | null>(null);
  const [session, setSession] = useState<{ items: PracticeSessionItem[]; position: SessionPosition } | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const base = `/o/${partition.organizationId}/e/${ensembleId}/practice`;
  const scope = `${partition.userId}:${partition.organizationId}:${ensembleId}`;
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const authorized = await readOfflineAuthorization(partition);
      if (authorized.status !== "valid") { if (!cancelled) setUnavailable(true); return; }
      const ready = await Promise.all(packages.filter(record => record.ensembleId === ensembleId && record.userId === partition.userId &&
        record.organizationId === partition.organizationId && record.membershipId === partition.membershipId && record.status === "ready").map(async record => {
        const assets = await Promise.all(record.manifest.assets.map(async asset => await isOfflineAssetReady(asset)));
        return assets.every(Boolean) ? memberPracticeManifest(record.manifest) : null;
      }));
      if (cancelled) return;
      const available = ready.filter(item => item !== null);
      setManifests(available);
      const query = new URLSearchParams(window.location.search);
      const ids = (query.get("items") ?? "").split(",").filter(Boolean);
      if (ids.length) {
        const candidates = offlineSessionCandidates(data, available, ensembleId);
        const items = ids.map(id => candidates.find(item => item.id === id));
        if (ids.length <= SESSION_DEFAULTS.maxItems && new Set(ids).size === ids.length && items.every(item => item !== undefined)) setSession({ items, position: readSessionPosition(query, items.length) });
        else setUnavailable(true);
      }
    })().catch(() => { if (!cancelled) setUnavailable(true); });
    return () => { cancelled = true; };
  }, [data, ensembleId, packages, partition]);
  if (unavailable) return <div className="space-y-4"><p>{t("unavailable")}</p><a className="inline-flex min-h-11 items-center underline" href={base}>{t("finish")}</a></div>;
  if (!manifests) return <p role="status">{t("loading")}</p>;
  const candidates = offlineSessionCandidates(data, manifests, ensembleId);
  if (!session) return <GuidedPracticeStart candidates={candidates} href={`${base}/session`} scope={scope} onStart={items => {
    const position = { index: 0, ended: false, outcomes: "" };
    const href = `${base}/session?${sessionQuery(items.map(item => item.id), position)}`;
    if (!window.location.pathname.endsWith("/session")) {
      // Document navigation invokes the precached offline shell; RSC navigation needs a server.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign(href);
      return;
    }
    window.history.replaceState(null, "", href);
    setSession({ items, position });
  }} />;
  const item = session.items[session.position.index];
  const manifest = manifests.find(value => value.piece.id === item.pieceId);
  const assignment = data.practiceAssignments.find(value => value.id === item.sourceId);
  return <PracticeSessionShell items={session.items} position={session.position} scope={scope} exitHref={base} onNavigate={async position => {
    try {
      if ((await readOfflineAuthorization(partition)).status !== "valid") { setUnavailable(true); return; }
      window.history.replaceState(null, "", `${base}/session?${sessionQuery(session.items.map(value => value.id), position)}`);
      setSession({ ...session, position });
    } catch { setUnavailable(true); }
  }}>
    {manifest ? <OfflineSavedPiece manifest={manifest} practiceSectionId={item.practiceSectionId} focused /> : assignment ? <OfflinePracticeAssignment assignment={assignment} /> : <p>{t("unavailable")}</p>}
  </PracticeSessionShell>;
}

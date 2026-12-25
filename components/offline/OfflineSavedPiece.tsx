"use client";

import { resolveMeasureRangeToLoop } from "@/lib/measure-maps";
import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { resolvePracticePassageLoop } from "@/lib/practice-passage-loop";
import {
  OfflineMusicXmlViewer,
  OfflineMusicXmlPracticePlayer,
  OfflinePdfViewer,
  OfflinePracticeAudioPlayer,
  OfflineVoiceMixerPlayer,
} from "@/components/offline/OfflineMedia";
import type { OfflinePiecePackageManifest } from "@/lib/offline/types";
import type { VoiceMixerPlaybackSet } from "@/lib/voice-mixer/model";
import { OfflinePieceControl } from "@/components/offline/OfflinePieceControl";

export function OfflineSavedPiece({
  manifest,
  practiceSectionId,
  focused = false,
}: {
  manifest: OfflinePiecePackageManifest;
  practiceSectionId?: string;
  focused?: boolean;
}) {
  const t = useTranslations("offline.savedPiece");
  const assetsById = useMemo(
    () => new Map(manifest.assets.map((asset) => [asset.assetId, asset])),
    [manifest.assets],
  );
  const pdfs = manifest.assets.filter((asset) => asset.assetType === "pdf");
  const audio = manifest.assets.filter(
    (asset) => asset.assetType === "audio" && asset.logicalGroupId === null,
  );
  const musicXml = manifest.assets.filter(
    (asset) => asset.assetType === "musicxml" && asset.logicalGroupId === null,
  );
  const productionMusicXmlIds = new Set(
    manifest.musicXmlPlaybackAssetIds ?? [],
  );
  const mapsByAssetId = useMemo(
    () => new Map(manifest.measureMaps.map((map) => [map.audioAssetId, map])),
    [manifest.measureMaps],
  );
  const playbackSets = useMemo<VoiceMixerPlaybackSet[]>(
    () => manifest.mixerSets.map((set) => ({
      id: set.id,
      mapEntries: set.mapEntries,
      measureMapId: set.measureMapId,
      name: set.name,
      tracks: set.tracks.map((track) => ({
        durationSeconds: track.durationSeconds,
        id: track.id,
        label: track.label,
        pieceFileId: track.assetId,
        role: track.role,
        signedUrl: null,
        voiceGroupId: track.voiceGroupId,
        voiceGroupLabel: track.voiceGroupLabel
          ?? (track.role === "voice" ? track.label : null),
      })),
    })),
    [manifest.mixerSets],
  );

  const sections = (focused ? manifest.practiceSections.filter(section => section.id === practiceSectionId) : manifest.practiceSections).filter(section => section.isStandalone !== false);

  const selectedSection = sections.find(section => section.id === practiceSectionId);
  const PieceHeading = focused ? "h3" : "h1";
  const selectedSet = selectedSection && selectedSection.startMeasure !== null && selectedSection.endMeasure !== null
    ? playbackSets.find(set => {
      const loop = resolveMeasureRangeToLoop({ mapEntries: [...set.mapEntries], startMeasure: selectedSection.startMeasure!, endMeasure: selectedSection.endMeasure!, startOccurrence: 1, endOccurrence: 1 });
      return loop.startSeconds !== null && loop.endSeconds !== null;
    }) : null;

  return (
    <article className="space-y-6" data-testid="offline-saved-piece">
      <header className="space-y-2 border-b border-[var(--workspace-border)] pb-5">
        <p className="text-xs font-semibold uppercase tracking-wide text-teal-700">{t("eyebrow")}</p>
        <PieceHeading className="text-3xl font-bold text-slate-950">{manifest.piece.title}</PieceHeading>
        {manifest.piece.composer ? <p className="text-slate-600">{manifest.piece.composer}</p> : null}
        {!focused ? <OfflinePieceControl manifest={manifest} rememberOpened={false} /> : null}
      </header>

      {manifest.piece.practiceNote ? (
        <section className="rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface-muted)] p-4">
          <h2 className="font-semibold text-slate-950">{t("practiceNotes")}</h2>
          <p className="mt-2 leading-7 text-slate-700">{manifest.piece.practiceNote}</p>
        </section>
      ) : null}

      {sections.length > 0 ? (
        <section className="space-y-3">
          <h2 className="text-xl font-semibold text-slate-950">{t("difficultPassages")}</h2>
          {sections.map((section) => {
            const audioLoop = resolvePracticePassageLoop({
              audioStartSeconds: section.audioStartSeconds,
              audioEndSeconds: section.audioEndSeconds,
              startMeasure: section.startMeasure,
              endMeasure: section.endMeasure,
              mapEntries: section.audioAssetId
                ? mapsByAssetId.get(section.audioAssetId)?.entries
                : undefined,
            });
            return (
              <article className="rounded-lg border border-slate-200 bg-white p-4" key={section.id}>
                <h3 className="font-semibold text-slate-950">{section.title}</h3>
                {section.startMeasure !== null || section.endMeasure !== null ? (
                  <p className="mt-1 text-sm text-slate-600">
                    {t("bars", { end: section.endMeasure ?? "?", start: section.startMeasure ?? "?" })}
                  </p>
                ) : null}
                {section.description ? <p className="mt-2 text-sm text-slate-600">{section.description}</p> : null}
                {section.audioAssetId && assetsById.get(section.audioAssetId) ? (
                  <div className="mt-4">
                    <OfflinePracticeAudioPlayer
                      allowRemote={false}
                      allowCustomLoopEditing={false}
                      asset={assetsById.get(section.audioAssetId)!}
                      defaultPlaybackRate={(section.defaultTempoPercent ?? 100) / 100}
                      loopEnd={audioLoop.endSeconds}
                      loopEndTrimMs={mapsByAssetId.get(section.audioAssetId)?.loopEndTrimMs}
                      loopStart={audioLoop.startSeconds}
                      mapEntries={mapsByAssetId.get(section.audioAssetId)?.entries.slice()}
                      title={section.title}
                    />
                  </div>
                ) : null}
                {section.musicXmlAssetId &&
                assetsById.get(section.musicXmlAssetId) &&
                productionMusicXmlIds.has(section.musicXmlAssetId) ? (
                  <div className="mt-4">
                    <OfflineMusicXmlPracticePlayer
                      {...manifest.musicXmlPlaybackTempoSettings?.[section.musicXmlAssetId]}
                      defaultTempoBpm={section.musicXmlDefaultTempoBpm ?? manifest.musicXmlPlaybackTempoSettings?.[section.musicXmlAssetId]?.defaultTempoBpm ?? 100}
                      allowRemote={false}
                      asset={assetsById.get(section.musicXmlAssetId)!}
                      initialWrittenRange={
                        section.startMeasure !== null && section.endMeasure !== null
                          ? {
                              endMeasure: section.endMeasure,
                              id: section.id,
                              startMeasure: section.startMeasure,
                              title: section.title,
                            }
                          : null
                      }
                      mappings={
                        manifest.musicXmlPlaybackMappings?.[
                          section.musicXmlAssetId
                        ]
                      }
                      memberVoiceGroupId={manifest.memberVoiceGroupId ?? null}
                      scoreFollowingEnabled={
                        manifest.musicXmlScoreFollowingEnabled === true &&
                        manifest.musicXmlScoreFollowingAssetIds?.includes(section.musicXmlAssetId) === true
                      }
                      title={section.title}
                    />
                  </div>
                ) : section.musicXmlAssetId && assetsById.get(section.musicXmlAssetId) ? (
                  <div className="mt-4">
                    <OfflineMusicXmlViewer
                      allowRemote={false}
                      asset={assetsById.get(section.musicXmlAssetId)!}
                      headingLevel="h3"
                      title={section.title}
                    />
                  </div>
                ) : null}
              </article>
            );
          })}
        </section>
      ) : null}

      {playbackSets.length > 0 ? (
        <section className="space-y-3" data-testid="offline-saved-mixer">
          <h2 className="text-xl font-semibold text-slate-950">{t("mixer")}</h2>
          <OfflineVoiceMixerPlayer
            allowRemote={false}
            assets={manifest.assets}
            initialPassage={selectedSet && selectedSection ? { id: selectedSection.id, title: selectedSection.title, playbackSetId: selectedSet.id, startMeasure: selectedSection.startMeasure!, endMeasure: selectedSection.endMeasure!, defaultTempoPercent: selectedSection.defaultTempoPercent ?? 100 } : null}
            memberVoiceGroupId={null}
            playbackSets={playbackSets}
          />
        </section>
      ) : null}

      {audio.length > 0 ? (
        <section className="space-y-3" data-testid="offline-saved-audio">
          <h2 className="text-xl font-semibold text-slate-950">{t("playbacks")}</h2>
          {audio.map((asset) => {
            const map = mapsByAssetId.get(asset.assetId);
            return (
              <OfflinePracticeAudioPlayer
                allowRemote={false}
                asset={asset}
                key={asset.assetId}
                loopEndTrimMs={map?.loopEndTrimMs}
                mapEntries={map ? [...map.entries] : undefined}
                title={asset.title}
              />
            );
          })}
        </section>
      ) : null}

      {pdfs.length > 0 ? (
        <section className="space-y-3" data-testid="offline-saved-pdf">
          <h2 className="text-xl font-semibold text-slate-950">{t("sheetMusic")}</h2>
          <OfflinePdfViewer
            allowRemote={false}
            annotationContext={{
              canEditShared: manifest.canEditSharedAnnotations,
              annotations: manifest.annotations ?? [],
              apiBaseUrl: null,
              organizationId: manifest.organizationId,
              readOnly: true,
              userId: manifest.userId,
            }}
            files={pdfs.map((asset) => ({ asset, id: asset.assetId, title: asset.title }))}
          />
        </section>
      ) : null}

      {musicXml.map((asset) =>
        productionMusicXmlIds.has(asset.assetId) ? (
          <OfflineMusicXmlPracticePlayer
            {...manifest.musicXmlPlaybackTempoSettings?.[asset.assetId]}
            defaultTempoBpm={manifest.musicXmlPlaybackTempoSettings?.[asset.assetId]?.defaultTempoBpm ?? 100}
            allowRemote={false}
            asset={asset}
            key={asset.assetId}
            mappings={manifest.musicXmlPlaybackMappings?.[asset.assetId]}
            memberVoiceGroupId={manifest.memberVoiceGroupId ?? null}
            scoreFollowingEnabled={
              manifest.musicXmlScoreFollowingEnabled === true &&
                        manifest.musicXmlScoreFollowingAssetIds?.includes(asset.assetId) === true
            }
            title={asset.title}
          />
        ) : (
          <OfflineMusicXmlViewer
            allowRemote={false}
            asset={asset}
            headingLevel="h3"
            key={asset.assetId}
            title={asset.title}
          />
        ),
      )}

      {manifest.assets.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 px-4 py-5 text-sm text-slate-600">
          {t("noFiles")}
        </p>
      ) : null}
    </article>
  );
}

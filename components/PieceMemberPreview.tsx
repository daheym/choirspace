import Link from "next/link";
import { randomUUID } from "node:crypto";
import { ScoreSourceProvider } from "@/components/offline/ScoreSourceProvider";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { BackLink } from "@/components/BackLink";
import { FileList } from "@/components/FileList";
import { MusicExerciseViewer } from "@/components/MusicExerciseViewer";
import { MusicXmlPracticePlayer } from "@/components/MusicXmlPracticePlayer";
import { musicXmlPlaybackTempoSettings } from "@/lib/musicxml-playback/tempo";
import { MusicXmlViewer } from "@/components/MusicXmlViewer";
import { PieceReferenceRecordingCard } from "@/components/PieceReferenceRecordingCard";
import { PracticeAudioPlayer } from "@/components/PracticeAudioPlayer";
import { AssignmentDueChip } from "@/components/practice/AssignmentDueChip";
import { PieceSectionNavigation } from "@/components/pieces/PieceSectionNavigation";
import { resolvePracticePassageLoop } from "@/lib/practice-passage-loop";
import { RecordingCard } from "@/components/RecordingCard";
import {
  type VoiceMixerInitialPassage,
} from "@/components/VoiceMixerPlayer";
import { PdfViewer } from "@/components/pdf/PdfViewer";
import {
  OfflineMusicExerciseViewer,
  OfflineMusicXmlPracticePlayer,
  OfflineMusicXmlViewer,
  OfflinePdfViewer,
  OfflinePracticeAudioPlayer,
  OfflineVoiceMixerPlayer,
} from "@/components/offline/OfflineMedia";
import { OfflinePieceControl } from "@/components/offline/OfflinePieceControl";
import { canUseOfflineMode } from "@/lib/offline/access";
import { WorkspaceStatusChip } from "@/components/workspace/Workspace";
import { statusLabel } from "@/lib/format";
import {
  isSupportedLoopMeasure,
  resolveMeasureRangeToLoop,
} from "@/lib/measure-maps";
import { databaseEntryToMeasureMapEntry } from "@/lib/measure-maps-server";
import { buildOrganizationScopedPath } from "@/lib/access/organization-route";
import { buildEnsemblePiecesPath } from "@/lib/access/ensemble-route";
import {
  loadPieceMemberData,
  type PiecesReadContext,
  type PracticeSectionWithAudience,
} from "@/lib/pieces/read-model";
import type { VoiceMixerPlaybackSet } from "@/lib/voice-mixer/model";
import {
  audienceVoiceGroupIds,
  isVoiceAudienceVisible,
  isVoiceAudienceVisibleToMember,
  voiceAudienceLabel,
} from "@/lib/voice-groups";
import { filterVisiblePracticeSections } from "@/lib/practice-section-visibility";
import { filterPieceMemberAudience } from "@/lib/pieces/member-audience";
import type { Piece } from "@/types/database";
import { buildAuthorizedOfflinePiecePackage } from "@/lib/offline/package-server";
import {
  isMusicXmlPlaybackEligible,
  isMusicXmlScoreFollowingEligible,
} from "@/lib/musicxml-playback/eligibility";
import {
  isCurrentMusicXmlAnalysis,
  musicXmlPlaybackAnalysisFromRelation,
  musicXmlMappingsForCompiler,
} from "@/lib/musicxml-playback/analysis";

export type PiecePlaybackFilter = "my" | "all";

export type PieceLegacyWriteSlots = Readonly<{
  renderAssignmentCompletion?: (props: Readonly<{
    assignmentId: string;
    completed: boolean;
    doneLabel: string;
    ensembleId: string;
    errorLabel: string;
    markDoneLabel: string;
    organizationId: string;
    pendingLabel: string;
  }>) => ReactNode;
}>;

const minMusicXmlPlaybackTempoBpm = 40;
const maxMusicXmlPlaybackTempoBpm = 200;

export async function PieceMemberPreview({
  focused = false,
  activePlaybackFilter,
  activityOrganizationId,
  backHref,
  backLabel,
  context,
  piece,
  previewBasePath,
  requestedAssignmentId,
  requestedPracticePassage,
  enablePersonalPdfAnnotations = false,
  optimizeScoreLoading = false,
  writeSlots = null,
}: {
  focused?: boolean;
  activePlaybackFilter: PiecePlaybackFilter;
  activityOrganizationId?: string;
  backHref: string;
  backLabel: ReactNode;
  context: PiecesReadContext;
  piece: Piece;
  previewBasePath: string;
  requestedAssignmentId?: string;
  requestedPracticePassage?: string;
  enablePersonalPdfAnnotations?: boolean;
  optimizeScoreLoading?: boolean;
  writeSlots?: PieceLegacyWriteSlots | null;
}) {
  const { choirContext } = context;
  const organizationId = choirContext.organizationId;
  const memberVoiceGroupId = context.memberVoiceGroupId ?? null;
  const [t, practiceT, statusT, audience, locale, fullData] = await Promise.all([
    getTranslations("pieces"),
    getTranslations("practice"),
    getTranslations("pieces.status"),
    getTranslations("voiceGroups.audience"),
    getLocale(),
    loadPieceMemberData(context, piece, {
      includeAssetUrls: choirContext.role === "guest",
      includeCompletion: Boolean(writeSlots?.renderAssignmentCompletion),
      includeRecordingUrls: true,
    }),
  ]);

  if (!fullData) {
    notFound();
  }
  const data = focused ? filterPieceMemberAudience(fullData, context) : fullData;

  const {
    assignments,
    maps,
    resourceActivity,
    sections,
    signedFiles,
    signedRecordings,
    signedReferenceRecordings,
    voiceMixer,
  } = data;
  const offlinePackage = !canUseOfflineMode(choirContext.role)
    ? null
    : await buildAuthorizedOfflinePiecePackage(context, piece, fullData);
  const offlineAssets = offlinePackage?.availableAssets ?? [];
  const pdfAnnotationContext =
    enablePersonalPdfAnnotations && offlinePackage
      ? {
          canEditShared: offlinePackage.manifest.canEditSharedAnnotations,
          annotations: offlinePackage.manifest.annotations ?? [],
          apiBaseUrl: `/api/o/${organizationId}/e/${context.ensembleId}/pieces/${piece.id}/pdf-annotations`,
          organizationId,
          readOnly: false,
          userId: choirContext.userId,
        }
      : null;
  const offlineAssetById = new Map(
    offlineAssets.map((asset) => [asset.assetId, asset]),
  );
  const signedFileById = new Map(signedFiles.map((file) => [file.id, file]));
  const measureMapsByAudioFileId = Object.fromEntries(
    maps.map((map) => [
      map.audio_file_id,
      map.measure_time_map_entries
        .toSorted((a, b) => a.play_index - b.play_index)
        .map(databaseEntryToMeasureMapEntry),
    ]),
  );
  const loopEndTrimMsByAudioFileId = Object.fromEntries(
    maps.map((map) => [
      map.audio_file_id,
      map.loop_end_trim_ms,
    ]),
  );
  const pieceAssignments = focused ? assignments.filter(item => item.id === requestedAssignmentId) : assignments;
  const completedAssignmentIds = new Set(
    resourceActivity
      .filter((item) => item.completed_at)
      .map((item) => item.resource_id),
  );
  const focusedSectionId = requestedPracticePassage ?? assignments.find(item => item.id === requestedAssignmentId)?.practice_section_id;
  const relevantSections = focused ? sections.filter(item => item.id === focusedSectionId) : sections;
  const pdfSheetMusicFiles = signedFiles.filter((file) => file.file_type === "pdf");
  const musicXmlSheetMusicFiles = signedFiles.filter(
    (file) => file.file_type === "musicxml" && file.is_sheet_music,
  );
  const sheetMusicCount =
    pdfSheetMusicFiles.length + musicXmlSheetMusicFiles.length;
  const audioPlaybackFiles = signedFiles.filter((file) => file.file_type === "audio");
  const musicXmlPlaybackFiles = signedFiles.filter(
    (file) => file.file_type === "musicxml" && file.is_musicxml_playback,
  );
  const standaloneMusicXmlPlaybackFiles = musicXmlPlaybackFiles.filter(
    (file) => !file.is_sheet_music,
  );
  const playbackCount =
    audioPlaybackFiles.length + standaloneMusicXmlPlaybackFiles.length;
  const isAdminUser =
    choirContext.role === "owner" || choirContext.role === "admin";
  const memberSectionIds = new Set(filterVisiblePracticeSections(sections, {
    ensembleId: context.ensembleId, memberVoiceGroupId, role: "member",
  }).map(section => section.id));
  const adminVisibleMaterials = isAdminUser && !focused ? [
    ...signedFiles.filter(file => !isVoiceAudienceVisibleToMember(file, memberVoiceGroupId)).map(file => ({
      id: `file-${file.id}`,
      title: file.title,
      type: file.file_type === "audio" ? t("adminVisibilityTypes.voicePlayback")
        : file.file_type === "pdf" ? t("sheetMusic")
        : file.file_type === "musicxml" ? (
          file.is_musicxml_playback
            ? t(file.is_sheet_music ? "adminVisibilityTypes.scoreAndPlayback" : "adminVisibilityTypes.musicXmlPlayback")
            : t("interactiveSheetMusic")
        ) : t("adminVisibilityTypes.other"),
    })),
    ...assignments.filter(assignment => !isVoiceAudienceVisibleToMember(assignment, memberVoiceGroupId)).map(assignment => ({ id: `assignment-${assignment.id}`, title: assignment.title, type: t("adminVisibilityTypes.assignment") })),
    ...sections.filter(section => !memberSectionIds.has(section.id)).map(section => ({ id: `section-${section.id}`, title: section.title, type: t("adminVisibilityTypes.passage") })),
  ] : [];
  const scoreFollowingEnabled = isMusicXmlScoreFollowingEligible({
    isAdmin: isAdminUser,
  });
  const canUseProductionMusicXmlPlayer = (file: (typeof signedFiles)[number]) => {
    const analysis = musicXmlPlaybackAnalysisFromRelation(
      file.musicxml_playback_analyses,
    );
    return isCurrentMusicXmlAnalysis(analysis, file.storage_path) &&
      analysis?.playable === true &&
      isMusicXmlPlaybackEligible({
        isAdmin: isAdminUser,
        isMusicXmlPlayback: file.is_musicxml_playback,
        organizationId,
        userId: choirContext.userId,
      });
  };
  const mappingsForMusicXmlFile = (file: (typeof signedFiles)[number]) =>
    musicXmlMappingsForCompiler(
      file.musicxml_part_mappings,
      file.storage_path,
    );
  const standaloneSections = relevantSections.filter(section => section.is_standalone !== false);
  const showDifficultPassages = standaloneSections.length > 0;
  const showTraditionalPlaybacks = playbackCount > 0 || isAdminUser;
  const showPlaybacks =
    showTraditionalPlaybacks ||
    voiceMixer.sets.length > 0 ||
    voiceMixer.issue !== null;
  const showSheetMusic = sheetMusicCount > 0 || isAdminUser;
  const requestedAssignmentSectionId = pieceAssignments.find(
    (assignment) => assignment.id === requestedAssignmentId,
  )?.practice_section_id;
  const selectedPracticeSection = relevantSections.find(
      (section) =>
        section.id === requestedPracticePassage ||
        (!requestedPracticePassage &&
          section.id === requestedAssignmentSectionId),
    );
  const selectedMixerPassage = mixerPassageForSection(
    selectedPracticeSection,
    voiceMixer.sets,
  );
  const rangeAudioFiles = selectedPracticeSection?.playback_set_id
    ? audioPlaybackFiles.filter(file => file.playbackSetId === selectedPracticeSection.playback_set_id)
    : selectedPracticeSection?.created_for_assignment_id && selectedPracticeSection.audio_file_id
      ? audioPlaybackFiles.filter(file => file.id === selectedPracticeSection.audio_file_id)
      : audioPlaybackFiles;
  const visibleAudioPlaybackFiles =
    activePlaybackFilter === "all" || Boolean(selectedPracticeSection?.created_for_assignment_id && selectedPracticeSection.audio_file_id)
      ? rangeAudioFiles
      : rangeAudioFiles.filter((file) =>
          isVoiceAudienceVisible({
            audienceScope: file.audience_scope,
            isAdmin: false,
            memberVoiceGroupId,
            selectedVoiceGroupIds: audienceVoiceGroupIds(file),
          }),
        );
  const visibleMusicXmlPlaybackFiles =
    activePlaybackFilter === "all"
      ? standaloneMusicXmlPlaybackFiles
      : standaloneMusicXmlPlaybackFiles.filter((file) =>
          isVoiceAudienceVisible({
            audienceScope: file.audience_scope,
            isAdmin: false,
            memberVoiceGroupId,
            selectedVoiceGroupIds: audienceVoiceGroupIds(file),
          }),
        );
  const visiblePlaybackCount =
    visibleAudioPlaybackFiles.length + visibleMusicXmlPlaybackFiles.length;
  const selectedMusicXmlPassage = musicXmlPassageForSection(
    selectedPracticeSection,
  );

  const PieceHeading = focused ? "h3" : "h1";
  const content = (
    <article className="space-y-5 sm:space-y-8">
        <header className="space-y-2 border-b border-[var(--workspace-border)] pb-3 sm:space-y-3 sm:pb-5">
          {!focused ? <BackLink href={backHref}>{backLabel}</BackLink> : null}
          <PieceHeading className="text-2xl font-bold text-slate-950 [overflow-wrap:anywhere] sm:text-3xl">{piece.title}</PieceHeading>
          <div className="flex flex-wrap items-center gap-2 sm:block sm:space-y-2">
            <p className="text-sm font-semibold text-teal-700">{piece.category}</p>
            <WorkspaceStatusChip tone={piece.status === "ready" ? "success" : piece.status === "archived" ? "neutral" : "accent"}>
              {statusLabel(piece.status, statusT)}
            </WorkspaceStatusChip>
          </div>
          {offlinePackage ? (
            <OfflinePieceControl manifest={offlinePackage.manifest} />
          ) : null}
        </header>

        {adminVisibleMaterials.length > 0 ? (
          <aside className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
            <h2 className="font-semibold">{t("adminVisibilityTitle")}</h2>
            <p className="mt-1">{t("adminVisibilityHelp")}</p>
            <ul className="mt-2 list-inside list-disc">
              {adminVisibleMaterials.map(material => <li key={material.id}><span className="font-semibold">{material.type}:</span> {material.title}</li>)}
            </ul>
          </aside>
        ) : null}

        <PieceSectionNavigation sticky={!focused} items={[
          ...(piece.practice_note ? [{ href: "#practice-notes", label: t("practiceNotes") }] : []),
          ...(pieceAssignments.length > 0 ? [{ href: "#assignments", label: practiceT("assignments") }] : []),
          ...(showDifficultPassages ? [{ href: "#difficult-passages", label: t("difficultPassages") }] : []),
          ...(showPlaybacks ? [{ href: "#playbacks", label: t("playbacks") }] : []),
          ...(showSheetMusic ? [{ href: "#sheet-music", label: t("sheetMusic") }] : []),
          ...(signedRecordings.length > 0 ? [{ href: "#concert-recordings", label: t("concertRecordings"), mobileLabel: t("concertRecordingsShort") }] : []),
          ...(signedReferenceRecordings.length > 0 || isAdminUser ? [{ href: "#reference-recordings", label: t("referenceRecordings"), mobileLabel: t("referenceRecordingsShort") }] : []),
        ]} />

        {piece.practice_note ? (
          <section className="rounded-xl border border-l-4 border-[var(--workspace-border)] border-l-[var(--workspace-accent)] bg-[var(--workspace-surface-muted)] p-4 sm:p-5" id="practice-notes">
            <h2 className="text-lg font-semibold text-slate-950">{t("practiceNotes")}</h2>
            <p className="mt-2 leading-7 text-slate-700">{piece.practice_note}</p>
          </section>
        ) : null}

        {pieceAssignments.length > 0 ? (
          <section className="space-y-3" id="assignments">
            <h2 className="text-xl font-semibold text-slate-950">{practiceT("assignments")}</h2>
            {pieceAssignments.map((assignment) => {
              const linkedSection = relevantSections.find(
                (section) => section.id === assignment.practice_section_id,
              );
              const linkedLoop = mixerPassageForSection(
                linkedSection,
                voiceMixer.sets,
              );
              const linkedPlaybackAnchor = linkedLoop ? "voice-mixer"
                : linkedSection?.audio_file_id || linkedSection?.playback_set_id ? "traditional-recordings" : "playbacks";
              const linkedMusicXmlFile = linkedSection?.musicxml_file_id
                ? signedFileById.get(linkedSection.musicxml_file_id)
                : null;
              const linkedMusicXmlPassage =
                linkedMusicXmlFile &&
                canUseProductionMusicXmlPlayer(linkedMusicXmlFile)
                  ? musicXmlPassageForSection(linkedSection)
                  : null;

              return (
              <article
                className="rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-4 shadow-[var(--workspace-shadow)]"
                id={`assignment-${assignment.id}`}
                key={assignment.id}
              >
                <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
                  <div className="min-w-0 [overflow-wrap:anywhere]">
                    <p className="text-xs font-semibold uppercase tracking-wide text-teal-700">
                      {practiceT("assignment")} · {voiceAudienceLabel(assignment, audience("all"))}
                    </p>
                    <h3 className="mt-1 font-semibold text-slate-950">{assignment.title}</h3>
                  </div>
                  {assignment.due_at ? (
                    <AssignmentDueChip dueAt={assignment.due_at} locale={locale} t={practiceT} />
                  ) : null}
                </div>
                {linkedSection?.start_measure !== null && linkedSection?.start_measure !== undefined ? (
                  <p className="mt-2 text-sm text-slate-600">{t("bars", { start: String(linkedSection.start_measure), end: String(linkedSection.end_measure ?? "?") })}</p>
                ) : null}
                {assignment.description ? (
                  <p className="mt-2 text-sm leading-6 text-slate-600">{assignment.description}</p>
                ) : null}
                <div className="mt-3 flex flex-wrap items-start gap-3">
                  {linkedLoop || linkedMusicXmlPassage || linkedSection?.audio_file_id || linkedSection?.playback_set_id ? (
                    <a
                      className="inline-flex min-h-10 items-center rounded-lg bg-teal-700 px-3 py-2 text-sm font-semibold text-white"
                      href={focused ? `#${linkedPlaybackAnchor}` : assignmentLoopHref(
                        previewBasePath,
                        assignment.id,
                        linkedPlaybackAnchor,
                      )}
                    >
                      {practiceT("openPlaybackLoop", {
                        end: linkedSection?.end_measure ?? "?",
                        start: linkedSection?.start_measure ?? "?",
                      })}
                    </a>
                  ) : null}
                  {writeSlots?.renderAssignmentCompletion ? (
                    <div>
                      {writeSlots.renderAssignmentCompletion({
                        assignmentId: assignment.id,
                        completed: completedAssignmentIds.has(assignment.id),
                        doneLabel: practiceT("assignmentDone"),
                        ensembleId: context.ensembleId,
                        errorLabel: practiceT("assignmentCompletionFailed"),
                        markDoneLabel: practiceT("markAssignmentDone"),
                        organizationId,
                        pendingLabel: practiceT("savingAssignmentCompletion"),
                      })}
                    </div>
                  ) : null}
                </div>
              </article>
              );
            })}
          </section>
        ) : null}

        {showDifficultPassages ? (
          <section className="space-y-3" id="difficult-passages">
            <h2 className="text-xl font-semibold text-slate-950">{t("difficultPassages")}</h2>
            <div className="space-y-3">
              {relevantSections.length > 0 ? (
                standaloneSections.map((section) => {
                  const audioFile = section.audio_file_id
                    ? signedFileById.get(section.audio_file_id)
                    : null;
                  const musicXmlFile = section.musicxml_file_id
                    ? signedFileById.get(section.musicxml_file_id)
                    : null;
                  const offlineAudioAsset = audioFile
                    ? offlineAssetById.get(audioFile.id)
                    : null;
                  const offlineMusicXmlAsset = musicXmlFile
                    ? offlineAssetById.get(musicXmlFile.id)
                    : null;
                  const mixerPassage = mixerPassageForSection(
                    section,
                    voiceMixer.sets,
                  );
                  const audioLoop = resolvePracticePassageLoop({
                    audioStartSeconds: section.audio_start_seconds,
                    audioEndSeconds: section.audio_end_seconds,
                    startMeasure: section.start_measure,
                    endMeasure: section.end_measure,
                    mapEntries: section.audio_file_id
                      ? measureMapsByAudioFileId[section.audio_file_id]
                      : undefined,
                  });
                  const practiceTarget = mixerPassage
                    ? (focused ? "#voice-mixer" : mixerPassageHref(previewBasePath, section.id))
                    : section.playback_set_id
                      ? (focused ? "#traditional-recordings" : mixerPassageHref(previewBasePath, section.id, "traditional-recordings"))
                    : offlineAudioAsset || audioFile?.signedUrl
                      ? `#passage-player-${section.id}`
                      : offlineMusicXmlAsset || musicXmlFile?.signedUrl
                      ? `#passage-exercise-${section.id}`
                      : "#playbacks";

                  return (
                    <section
                      className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm"
                      id={`passage-${section.id}`}
                      key={section.id}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 flex-1 basis-40">
                          <h3 className="font-semibold text-slate-950">{section.title}</h3>
                          <p className="mt-1 text-sm text-slate-500">
                            {section.start_measure || section.end_measure
                              ? t("bars", {
                                  start: String(section.start_measure ?? "?"),
                                  end: String(section.end_measure ?? "?"),
                                })
                              : t("difficultPassages")}
                          </p>
                        </div>
                        <a
                          className="shrink-0 rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white"
                          href={practiceTarget}
                        >
                          {t("practiceThis")}
                        </a>
                      </div>
                      {section.description ? (
                        <p className="mt-3 text-sm leading-6 text-slate-600">
                          {section.description}
                        </p>
                      ) : null}
                      {offlineAudioAsset ? (
                        <div className="mt-4" id={`passage-player-${section.id}`}>
                          <OfflinePracticeAudioPlayer
                            allowCustomLoopEditing={false}
                            asset={offlineAudioAsset}
                            title={`${section.title} - ${audioFile?.title ?? ""}`}
                            loopStart={audioLoop.startSeconds}
                            loopEnd={audioLoop.endSeconds}
                            loopEndTrimMs={
                              section.audio_file_id
                                ? loopEndTrimMsByAudioFileId[section.audio_file_id]
                                : undefined
                            }
                            defaultPlaybackRate={(section.default_tempo_percent ?? 100) / 100}
                            mapEntries={
                              section.audio_file_id
                                ? measureMapsByAudioFileId[section.audio_file_id]
                                : undefined
                            }
                          />
                        </div>
                      ) : audioFile?.signedUrl ? (
                        <div className="mt-4" id={`passage-player-${section.id}`}>
                          <PracticeAudioPlayer
                            allowCustomLoopEditing={false}
                            src={audioFile.signedUrl}
                            title={`${section.title} - ${audioFile.title}`}
                            loopStart={audioLoop.startSeconds}
                            loopEnd={audioLoop.endSeconds}
                            loopEndTrimMs={
                              section.audio_file_id
                                ? loopEndTrimMsByAudioFileId[section.audio_file_id]
                                : undefined
                            }
                            defaultPlaybackRate={(section.default_tempo_percent ?? 100) / 100}
                            mapEntries={
                              section.audio_file_id
                                ? measureMapsByAudioFileId[section.audio_file_id]
                                : undefined
                            }
                          />
                        </div>
                      ) : !(offlineMusicXmlAsset || musicXmlFile?.signedUrl) ? (
                        <p className="mt-3 text-xs font-medium text-slate-500">
                          {t("noAudioLoop")}
                        </p>
                      ) : null}
                      {offlineMusicXmlAsset &&
                      musicXmlFile &&
                      canUseProductionMusicXmlPlayer(musicXmlFile) ? (
                        <div className="mt-4" id={`passage-exercise-${section.id}`}>
                          <OfflineMusicXmlPracticePlayer
                            {...musicXmlPlaybackTempoSettings({ ...musicXmlFile, musicxml_default_tempo_bpm: section.musicxml_default_tempo_bpm ?? musicXmlFile.musicxml_default_tempo_bpm })}
                            adminDiagnostics={isAdminUser}
                            asset={offlineMusicXmlAsset}
                            initialWrittenRange={musicXmlPassageForSection(section)}
                            mappings={mappingsForMusicXmlFile(musicXmlFile)}
                            memberVoiceGroupId={memberVoiceGroupId}
                            scoreFollowingEnabled={scoreFollowingEnabled && musicXmlFile.is_musicxml_score_following}
                            title={`${section.title} - ${musicXmlFile.title}`}
                          />
                        </div>
                      ) : offlineMusicXmlAsset ? (
                        <div className="mt-4" id={`passage-exercise-${section.id}`}>
                          <OfflineMusicExerciseViewer
                            allowLooping={section.musicxml_renderer === "alphatab"}
                            allowTransposition={false}
                            asset={offlineMusicXmlAsset}
                            defaultTempoBpm={section.musicxml_default_tempo_bpm ?? 100}
                            defaultTransposeSemitones={0}
                            embedded
                            maxTransposeSemitones={0}
                            minTransposeSemitones={0}
                            rendererType={section.musicxml_renderer === "alphatab" ? "alphatab" : "osmd"}
                            title={`${section.title} - ${musicXmlFile?.title ?? ""}`}
                          />
                        </div>
                      ) : musicXmlFile?.signedUrl &&
                        canUseProductionMusicXmlPlayer(musicXmlFile) ? (
                        <div className="mt-4" id={`passage-exercise-${section.id}`}>
                          <MusicXmlPracticePlayer
                            {...musicXmlPlaybackTempoSettings({ ...musicXmlFile, musicxml_default_tempo_bpm: section.musicxml_default_tempo_bpm ?? musicXmlFile.musicxml_default_tempo_bpm })}
                            adminDiagnostics={isAdminUser}
                            initialWrittenRange={musicXmlPassageForSection(section)}
                            mappings={mappingsForMusicXmlFile(musicXmlFile)}
                            memberVoiceGroupId={memberVoiceGroupId}
                            scoreFollowingEnabled={scoreFollowingEnabled && musicXmlFile.is_musicxml_score_following}
                            sourceFileId={musicXmlFile.id}
                            sourceFileName={musicXmlFile.storage_path.split("/").at(-1)}
                            sourceRevision={musicXmlFile.storage_path}
                            src={musicXmlFile.signedUrl}
                            title={`${section.title} - ${musicXmlFile.title}`}
                          />
                        </div>
                      ) : musicXmlFile?.signedUrl ? (
                        <div className="mt-4" id={`passage-exercise-${section.id}`}>
                          <MusicExerciseViewer
                            allowLooping={section.musicxml_renderer === "alphatab"}
                            allowTransposition={false}
                            defaultTempoBpm={section.musicxml_default_tempo_bpm ?? 100}
                            defaultTransposeSemitones={0}
                            embedded
                            maxTransposeSemitones={0}
                            minTransposeSemitones={0}
                            rendererType={
                              section.musicxml_renderer === "alphatab"
                                ? "alphatab"
                                : "osmd"
                            }
                            src={musicXmlFile.signedUrl}
                            title={`${section.title} - ${musicXmlFile.title}`}
                          />
                        </div>
                      ) : section.musicxml_file_id ? (
                        <p className="mt-3 text-xs font-medium text-slate-500">
                          {t("musicXmlUnavailable")}
                        </p>
                      ) : null}
                    </section>
                  );
                })
              ) : (
                <p className="rounded-lg border border-dashed border-slate-300 px-4 py-5 text-sm text-slate-600">
                  {t("noDifficultPassages")}
                </p>
              )}
            </div>
          </section>
        ) : null}

        {showPlaybacks ? (
          <section className="space-y-3" id="playbacks">
            <h2 className="text-xl font-semibold text-slate-950">{t("playbacks")}</h2>
            {voiceMixer.sets.length > 0 ? (
              <OfflineVoiceMixerPlayer
                cacheManifest={offlinePackage?.manifest}
                assets={offlineAssets}
                initialPassage={selectedMixerPassage}
                memberVoiceGroupId={memberVoiceGroupId}
                playbackSets={voiceMixer.sets}
              />
            ) : voiceMixer.issue ? (
              <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                {t(`voiceMixerIssues.${voiceMixer.issue}`)}
              </p>
            ) : null}
            {showTraditionalPlaybacks ? (
              <div className="flex scroll-mt-20 flex-col gap-3 pt-2 sm:flex-row sm:items-center sm:justify-between" id="traditional-recordings">
                {voiceMixer.sets.length > 0 ? (
                  <h3 className="text-lg font-semibold text-slate-950">{t("traditionalPlaybacks")}</h3>
                ) : null}
                {!focused ? <nav className="flex gap-2 text-sm font-semibold">
                  <PlaybackTab
                    active={activePlaybackFilter === "my"}
                    href={playbackHref("my", previewBasePath, requestedAssignmentId, requestedPracticePassage)}
                  >
                    {t("myVoice")}
                  </PlaybackTab>
                  <PlaybackTab
                    active={activePlaybackFilter === "all"}
                    href={playbackHref("all", previewBasePath, requestedAssignmentId, requestedPracticePassage)}
                  >
                    {t("allVoices")}
                  </PlaybackTab>
                </nav> : null}
              </div>
            ) : null}
            {showTraditionalPlaybacks && offlinePackage ? (
              <p className="text-sm text-slate-500">{t("playbackStorageHint")}</p>
            ) : null}
            {showTraditionalPlaybacks && visiblePlaybackCount > 0 ? (
              <div className="space-y-4">
                {visibleAudioPlaybackFiles.length > 0 ? (
                  <FileList
                    files={visibleAudioPlaybackFiles}
                    initialRange={selectedPracticeSection && (selectedPracticeSection.audio_file_id || selectedPracticeSection.playback_set_id) ? { id: selectedPracticeSection.id,
                      startMeasure: selectedPracticeSection.start_measure, endMeasure: selectedPracticeSection.end_measure,
                      defaultTempoPercent: selectedPracticeSection.default_tempo_percent ?? 100,
                      audioFileId: selectedPracticeSection.audio_file_id, audioStartSeconds: selectedPracticeSection.audio_start_seconds, audioEndSeconds: selectedPracticeSection.audio_end_seconds } : undefined}
                    loopEndTrimMsByAudioFileId={loopEndTrimMsByAudioFileId}
                    measureMapsByAudioFileId={measureMapsByAudioFileId}
                    offlineAssets={offlineAssets}
                    type="audio"
                  />
                ) : null}
                {visibleMusicXmlPlaybackFiles.map((file) => {
                  const minTempoBpm = clampMusicXmlPlaybackTempo(
                    file.musicxml_min_tempo_bpm ?? minMusicXmlPlaybackTempoBpm,
                  );
                  const maxTempoBpm = clampMusicXmlPlaybackTempo(
                    file.musicxml_max_tempo_bpm ?? maxMusicXmlPlaybackTempoBpm,
                  );
                  const defaultTempoBpm = clampMusicXmlPlaybackTempo(
                    file.musicxml_default_tempo_bpm ?? 100,
                    minTempoBpm,
                    maxTempoBpm,
                  );

                  const offlineAsset = offlineAssetById.get(file.id);
                  const useProductionPlayer = canUseProductionMusicXmlPlayer(file);
                  const initialWrittenRange =
                    selectedPracticeSection?.musicxml_file_id === file.id
                      ? selectedMusicXmlPassage
                      : null;
                  return offlineAsset && useProductionPlayer ? (
                    <OfflineMusicXmlPracticePlayer
                      {...musicXmlPlaybackTempoSettings(file)}
                      adminDiagnostics={isAdminUser}
                      asset={offlineAsset}
                      initialWrittenRange={initialWrittenRange}
                      key={file.id}
                      mappings={mappingsForMusicXmlFile(file)}
                      memberVoiceGroupId={memberVoiceGroupId}
                      scoreFollowingEnabled={scoreFollowingEnabled && file.is_musicxml_score_following}
                      showNotation={false}
                      title={file.title}
                    />
                  ) : offlineAsset ? (
                    <OfflineMusicExerciseViewer
                      allowLooping
                      allowTransposition={false}
                      asset={offlineAsset}
                      defaultTempoBpm={defaultTempoBpm}
                      defaultTransposeSemitones={0}
                      key={file.id}
                      maxTempoBpm={maxTempoBpm}
                      maxTransposeSemitones={0}
                      minTempoBpm={minTempoBpm}
                      minTransposeSemitones={0}
                      rendererType="alphatab"
                      showNotation={false}
                      title={`${file.title} - ${t("generatedPlayback")}`}
                    />
                  ) : file.signedUrl && useProductionPlayer ? (
                    <MusicXmlPracticePlayer
                      {...musicXmlPlaybackTempoSettings(file)}
                      adminDiagnostics={isAdminUser}
                      initialWrittenRange={initialWrittenRange}
                      key={file.id}
                      mappings={mappingsForMusicXmlFile(file)}
                      memberVoiceGroupId={memberVoiceGroupId}
                      scoreFollowingEnabled={scoreFollowingEnabled && file.is_musicxml_score_following}
                      showNotation={false}
                      sourceFileId={file.id}
                      sourceFileName={file.storage_path.split("/").at(-1)}
                      sourceRevision={file.storage_path}
                      src={file.signedUrl}
                      title={file.title}
                    />
                  ) : file.signedUrl ? (
                    <MusicExerciseViewer
                      allowLooping
                      allowTransposition={false}
                      defaultTempoBpm={defaultTempoBpm}
                      defaultTransposeSemitones={0}
                      key={file.id}
                      maxTempoBpm={maxTempoBpm}
                      maxTransposeSemitones={0}
                      minTempoBpm={minTempoBpm}
                      minTransposeSemitones={0}
                      rendererType="alphatab"
                      showNotation={false}
                      src={file.signedUrl}
                      title={`${file.title} - ${t("generatedPlayback")}`}
                    />
                  ) : (
                    <p
                      className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
                      key={file.id}
                    >
                      {t("fileCannotPlay", { title: file.title })}
                    </p>
                  );
                })}
              </div>
            ) : showTraditionalPlaybacks ? (
              <p className="rounded-lg border border-dashed border-slate-300 px-4 py-5 text-sm text-slate-600">
                {activePlaybackFilter === "my"
                  ? t("noVoicePlaybacks")
                  : t("noPlaybacks")}
              </p>
            ) : null}
          </section>
        ) : null}

        {showSheetMusic ? (
          <section className="space-y-3" id="sheet-music">
            <h2 className="text-xl font-semibold text-slate-950">{t("sheetMusic")}</h2>
            {sheetMusicCount > 0 ? (
              <div className="space-y-4">
                {pdfSheetMusicFiles.length > 0 ? (
                  offlinePackage ? (
                    <OfflinePdfViewer
                      annotationContext={pdfAnnotationContext}
                      files={pdfSheetMusicFiles.flatMap((file) => {
                        const asset = offlineAssetById.get(file.id);
                        return asset ? [{ asset, id: file.id, title: file.title }] : [];
                      })}
                    />
                  ) : (
                    <PdfViewer
                      annotationContext={pdfAnnotationContext}
                      files={pdfSheetMusicFiles}
                    />
                  )
                ) : null}
                {musicXmlSheetMusicFiles.map((file) => {
                  const offlineAsset = offlineAssetById.get(file.id);
                  const useProductionPlayer = canUseProductionMusicXmlPlayer(file);
                  const initialWrittenRange =
                    selectedPracticeSection?.musicxml_file_id === file.id
                      ? selectedMusicXmlPassage
                      : null;
                  return offlineAsset && useProductionPlayer ? (
                    <OfflineMusicXmlPracticePlayer
                      {...musicXmlPlaybackTempoSettings(file)}
                      adminDiagnostics={isAdminUser}
                      asset={offlineAsset}
                      initialWrittenRange={initialWrittenRange}
                      key={file.id}
                      mappings={mappingsForMusicXmlFile(file)}
                      memberVoiceGroupId={memberVoiceGroupId}
                      scoreFollowingEnabled={scoreFollowingEnabled && file.is_musicxml_score_following}
                      title={file.title}
                    />
                  ) : offlineAsset ? (
                      <OfflineMusicXmlViewer
                        asset={offlineAsset}
                        headingLevel="h3"
                        key={file.id}
                        title={file.title}
                      />
                    ) : file.signedUrl && useProductionPlayer ? (
                      <MusicXmlPracticePlayer
                        {...musicXmlPlaybackTempoSettings(file)}
                        adminDiagnostics={isAdminUser}
                        initialWrittenRange={initialWrittenRange}
                        key={file.id}
                        mappings={mappingsForMusicXmlFile(file)}
                        memberVoiceGroupId={memberVoiceGroupId}
                        scoreFollowingEnabled={scoreFollowingEnabled && file.is_musicxml_score_following}
                        sourceFileId={file.id}
                        sourceFileName={file.storage_path.split("/").at(-1)}
                        sourceRevision={file.storage_path}
                        src={file.signedUrl}
                        title={file.title}
                      />
                    ) : file.signedUrl ? (
                      <MusicXmlViewer
                        headingLevel="h3"
                        key={file.id}
                        src={file.signedUrl}
                        title={file.title}
                      />
                    ) : (
                    <p
                      className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
                      key={file.id}
                    >
                      {t("fileCannotOpen", { title: file.title })}
                    </p>
                  );
                })}
              </div>
            ) : (
              <p className="rounded-lg border border-dashed border-slate-300 px-4 py-5 text-sm text-slate-600">
                {t("noSheetMusic")}
              </p>
            )}
          </section>
        ) : null}

        {signedRecordings.length > 0 ? (
          <section className="space-y-3" id="concert-recordings">
            <h2 className="text-xl font-semibold text-slate-950">{t("concertRecordings")}</h2>
            {signedRecordings.map((recording) => (
              <RecordingCard
                key={recording.id}
                navigation={
                  activityOrganizationId
                    ? {
                        concertHref: (concertId) =>
                          buildOrganizationScopedPath(activityOrganizationId, [
                            "concerts",
                            concertId,
                          ]),
                        pieceHref: (pieceSlug) =>
                          context.ensembleId
                            ? buildEnsemblePiecesPath(
                                activityOrganizationId,
                                context.ensembleId,
                                [pieceSlug],
                              )
                            : buildOrganizationScopedPath(
                                activityOrganizationId,
                                ["pieces", pieceSlug],
                              ),
                      }
                    : undefined
                }
                recording={recording}
                showPieceLink={false}
              />
            ))}
          </section>
        ) : null}

        {signedReferenceRecordings.length > 0 || isAdminUser ? (
          <section className="space-y-3" id="reference-recordings">
            <h2 className="text-xl font-semibold text-slate-950">
              {t("referenceRecordings")}
            </h2>
            {signedReferenceRecordings.length > 0 ? (
              signedReferenceRecordings.map((recording) => (
                <PieceReferenceRecordingCard
                  activityOrganizationId={activityOrganizationId}
                  ensembleId={context.ensembleId}
                  key={recording.id}
                  pieceId={piece.id}
                  recording={recording}
                />
              ))
            ) : (
              <p className="rounded-lg border border-dashed border-slate-300 px-4 py-5 text-sm text-slate-600">
                {t("noReferenceRecordings")}
              </p>
            )}
          </section>
        ) : null}
    </article>
  );
  if (!optimizeScoreLoading || !offlinePackage) return content;
  const contextKey = JSON.stringify([
    choirContext.userId, organizationId, choirContext.membershipId,
    context.ensembleId, piece.id, choirContext.role, memberVoiceGroupId,
    randomUUID(),
  ]);
  return (
    <ScoreSourceProvider
      contextKey={contextKey}
      key={contextKey}
      sources={offlineAssets
        .filter((asset) => asset.assetType === "pdf" || asset.assetType === "musicxml")
        .map((asset) => ({ asset, initialUrl: signedFileById.get(asset.assetId)?.signedUrl ?? null }))}
    >
      {content}
    </ScoreSourceProvider>
  );
}

function playbackHref(
  playbacks: PiecePlaybackFilter,
  previewBasePath: string,
  assignmentId?: string,
  passageId?: string,
) {
  const [pathname, query] = previewBasePath.split("?");
  const params = new URLSearchParams(query);
  params.set("playbacks", playbacks);
  if (assignmentId) params.set("assignment", assignmentId);
  if (passageId) params.set("passage", passageId);
  return `${pathname}?${params.toString()}#traditional-recordings`;
}

function mixerPassageHref(previewBasePath: string, passageId: string, anchor: "voice-mixer" | "traditional-recordings" = "voice-mixer") {
  return `${previewBasePath}?${new URLSearchParams({ passage: passageId })}#${anchor}`;
}

function assignmentLoopHref(
  previewBasePath: string,
  assignmentId: string,
  anchor: "playbacks" | "voice-mixer" | "traditional-recordings",
) {
  return `${previewBasePath}?${new URLSearchParams({ assignment: assignmentId })}#${anchor}`;
}

function musicXmlPassageForSection(
  section:
    | Pick<
        PracticeSectionWithAudience,
        "end_measure" | "id" | "start_measure" | "title"
      >
    | undefined,
) {
  if (
    !section ||
    section.start_measure === null ||
    section.end_measure === null ||
    !isSupportedLoopMeasure(section.start_measure) ||
    !isSupportedLoopMeasure(section.end_measure)
  ) {
    return null;
  }
  return {
    endMeasure: section.end_measure,
    id: section.id,
    startMeasure: section.start_measure,
    title: section.title,
  } as const;
}

function mixerPassageForSection(
  section:
    | Pick<
        PracticeSectionWithAudience,
        | "default_tempo_percent"
        | "end_measure"
        | "id"
        | "start_measure"
        | "title"
        | "playback_set_id"
        | "audio_file_id"
        | "created_for_assignment_id"
      >
    | undefined,
  playbackSets: readonly VoiceMixerPlaybackSet[],
): VoiceMixerInitialPassage | null {
  if (
    !section ||
    section.start_measure === null ||
    section.end_measure === null ||
    !isSupportedLoopMeasure(section.start_measure) ||
    !isSupportedLoopMeasure(section.end_measure)
  ) {
    return null;
  }
  if (section.created_for_assignment_id && !section.playback_set_id) return null;
  for (const playbackSet of playbackSets) {
    if (section.playback_set_id && section.playback_set_id !== playbackSet.id) continue;
    const resolved = resolveMeasureRangeToLoop({
      mapEntries: [...playbackSet.mapEntries],
      startMeasure: section.start_measure,
      endMeasure: section.end_measure,
      startOccurrence: 1,
      endOccurrence: 1,
    });
    if (resolved.startSeconds !== null && resolved.endSeconds !== null) {
      return {
        defaultTempoPercent: section.default_tempo_percent ?? 100,
        endMeasure: section.end_measure,
        id: section.id,
        playbackSetId: playbackSet.id,
        startMeasure: section.start_measure,
        title: section.title,
      };
    }
  }
  return null;
}

function clampMusicXmlPlaybackTempo(
  value: number,
  min = minMusicXmlPlaybackTempoBpm,
  max = maxMusicXmlPlaybackTempoBpm,
) {
  if (!Number.isFinite(value)) {
    return min;
  }

  return Math.min(max, Math.max(min, value));
}

function PlaybackTab({
  active,
  children,
  href,
}: {
  active: boolean;
  children: ReactNode;
  href: string;
}) {
  return (
    <Link
      className={`shrink-0 rounded-md px-3 py-2 ${
        active ? "bg-teal-700 text-white" : "bg-white text-slate-700"
      }`}
      href={href}
      prefetch={false}
    >
      {children}
    </Link>
  );
}

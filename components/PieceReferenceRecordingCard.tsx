import { AudioPlayer } from "@/components/AudioPlayer";
import { ScopedReferenceRecordingAudioPlayer } from "@/components/pieces/ScopedPiecesActivity";
import { getTranslations } from "next-intl/server";
import type { PieceReferenceRecordingWithUrl } from "@/lib/piece-reference-recordings";
import { YouTubePlayer } from "@/components/YouTubePlayer";

export async function PieceReferenceRecordingCard({
  activityOrganizationId,
  ensembleId,
  pieceId,
  recording,
}: {
  activityOrganizationId?: string;
  ensembleId?: string;
  pieceId: string;
  recording: PieceReferenceRecordingWithUrl;
}) {
  const t = await getTranslations("pieces");

  return (
    <article className="space-y-3 rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-teal-700">
          {referenceRecordingTypeLabel(recording.recording_type, t)}
        </p>
        <h3 className="mt-1 font-semibold text-slate-950">{recording.title}</h3>
        {recording.description ? (
          <p className="mt-2 text-sm leading-6 text-slate-600">
            {recording.description}
          </p>
        ) : null}
      </div>

      {recording.recording_type === "audio" && recording.signedUrl ? (
        activityOrganizationId && ensembleId ? (
          <ScopedReferenceRecordingAudioPlayer
            ensembleId={ensembleId}
            organizationId={activityOrganizationId}
            pieceId={pieceId}
            recordingId={recording.id}
            src={recording.signedUrl}
          />
        ) : (
          <AudioPlayer src={recording.signedUrl} />
        )
      ) : null}

      {recording.recording_type === "youtube" && recording.youtube_video_id ? (
        <div className="space-y-3">
          <YouTubePlayer
            videoId={recording.youtube_video_id}
            sourceUrl={recording.external_url}
            title={recording.title}
          />
          {recording.external_url ? (
            <a
              className="inline-flex min-h-11 items-center rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-800"
              href={recording.external_url}
              rel="noreferrer"
              target="_blank"
            >
              {t("watchOnYoutube")}
            </a>
          ) : null}
        </div>
      ) : null}

      {recording.recording_type === "external_link" && recording.external_url ? (
        <a
          className="inline-flex min-h-11 items-center rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white"
          href={recording.external_url}
          rel="noreferrer"
          target="_blank"
        >
          {t("openReference")}
        </a>
      ) : null}

      {recording.recording_type === "audio" && !recording.signedUrl ? (
        <p className="text-sm text-slate-500">
          {t("referenceUnavailable")}
        </p>
      ) : null}
    </article>
  );
}

function referenceRecordingTypeLabel(type: string, t: (key: string) => string) {
  switch (type) {
    case "youtube":
      return "YouTube";
    case "external_link":
      return t("externalReference");
    default:
      return t("audioReference");
  }
}

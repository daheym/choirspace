import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { AudioPlayer } from "@/components/AudioPlayer";
import { formatDate } from "@/lib/format";
import type { RecordingWithUrl } from "@/lib/recordings";

export type RecordingCardNavigation = Readonly<{
  concertHref: ((projectId: string) => string) | null;
  pieceHref: ((pieceSlug: string) => string) | null;
}>;

const readOnlyRecordingNavigation: RecordingCardNavigation = {
  concertHref: null,
  pieceHref: null,
};

export function RecordingCard({
  navigation = readOnlyRecordingNavigation,
  recording,
  showPieceLink = true,
}: {
  navigation?: RecordingCardNavigation;
  recording: RecordingWithUrl;
  showPieceLink?: boolean;
}) {
  const t = useTranslations("concerts.recordingsCard");
  const locale = useLocale();

  return (
    <article className="space-y-3 rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-teal-700">
          {recordingTypeLabel(recording.recording_type, t)}
        </p>
        <h3 className="mt-1 font-semibold text-slate-950">{recording.title}</h3>
        {recording.description ? (
          <p className="mt-2 text-sm leading-6 text-slate-600">{recording.description}</p>
        ) : null}
      </div>
      <div className="space-y-1 text-sm text-slate-500">
        {recording.recording_date ? (
          <p>{t("recordedOn", { date: formatDate(recording.recording_date, locale) })}</p>
        ) : null}
        {recording.projects && recording.project_id ? (
          <p>
            {t("concert")}{" "}
            {navigation.concertHref ? (
              <Link
                className="font-semibold text-teal-700"
                href={navigation.concertHref(recording.project_id)}
              >
                {recording.projects.title}
              </Link>
            ) : (
              <span className="font-semibold text-slate-700">
                {recording.projects.title}
              </span>
            )}
          </p>
        ) : null}
        {showPieceLink && recording.pieces ? (
          <p>
            {t("piece")}{" "}
            {navigation.pieceHref ? (
              <Link
                className="font-semibold text-teal-700"
                href={navigation.pieceHref(recording.pieces.slug)}
              >
                {recording.pieces.title}
              </Link>
            ) : (
              <span className="font-semibold text-slate-700">
                {recording.pieces.title}
              </span>
            )}
          </p>
        ) : null}
      </div>
      {recording.recording_type === "audio" && recording.signedUrl ? (
        <AudioPlayer src={recording.signedUrl} />
      ) : null}
      {recording.recording_type === "video" && recording.signedUrl ? (
        <a
          className="inline-flex min-h-11 items-center rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white"
          href={recording.signedUrl}
          rel="noreferrer"
          target="_blank"
        >
          {t("openVideo")}
        </a>
      ) : null}
      {recording.recording_type === "external_link" && recording.external_url ? (
        <a
          className="inline-flex min-h-11 items-center rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white"
          href={recording.external_url}
          rel="noreferrer"
          target="_blank"
        >
          {t("openRecording")}
        </a>
      ) : null}
      {recording.recording_type !== "external_link" && !recording.signedUrl ? (
        <p className="text-sm text-slate-500">{t("unavailable")}</p>
      ) : null}
    </article>
  );
}

function recordingTypeLabel(type: string, t: ReturnType<typeof useTranslations>) {
  switch (type) {
    case "video":
      return t("types.video");
    case "external_link":
      return t("types.externalRecording");
    default:
      return t("types.audio");
  }
}

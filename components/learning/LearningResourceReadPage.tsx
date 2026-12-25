import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { BackLink } from "@/components/BackLink";
import { MusicExerciseViewer } from "@/components/MusicExerciseViewer";
import { PdfViewer } from "@/components/pdf/PdfViewer";
import { canEditSharedAnnotations } from "@/lib/pdf-annotations/authority";
import { loadVisiblePdfAnnotationsForTarget } from "@/lib/pdf-annotations/server";
import {
  learningResourceHasYouTube,
  learningResourceIsMusicXmlExercise,
  learningResourceSupportsPdf,
} from "@/lib/learning-resources";
import {
  loadVisibleLearningResourceDetail,
  type LearningReadContext,
} from "@/lib/learning/read-model";
import { YouTubePlayer } from "@/components/YouTubePlayer";

const minLearningResourceMusicXmlTempoBpm = 40;
const maxLearningResourceMusicXmlTempoBpm = 200;

export async function LearningResourceReadPage({
  focused = false,
  backHref,
  context,
  resourceSlug,
}: {
  focused?: boolean;
  backHref: string;
  context: LearningReadContext;
  resourceSlug: string;
}) {
  const [t, detail] = await Promise.all([
    getTranslations("learning"),
    loadVisibleLearningResourceDetail(context, resourceSlug),
  ]);

  if (!detail) {
    notFound();
  }

  const {
    resource,
    signedAudioUrl,
    signedMusicXmlUrl,
    signedPdfUrl,
  } = detail;
  const guided = await getTranslations("guidedPractice");
  const isMusicXmlExercise = learningResourceIsMusicXmlExercise(
    resource.resource_type,
  );
  const initialPdfAnnotations =
    learningResourceSupportsPdf(resource.resource_type) && signedPdfUrl
      ? await loadVisiblePdfAnnotationsForTarget(
          {
            organizationId: context.organizationId,
            supabase: context.supabase,
            choirContext: context.choirContext,
          },
          { id: resource.id, kind: "learning_resource" },
        )
      : [];

  return (
    <div className="space-y-5">
      {!focused ? <BackLink href={backHref}>{t("backToLearning")}</BackLink> : null}
      <header>
        {!focused ? <>
        <p className="text-sm font-semibold uppercase tracking-wide text-teal-700">
          {resource.category === "Choir Practice" ? guided("types.exercise") : resource.category}
        </p>
        <h1 className="mt-1 text-3xl font-bold text-slate-950">
          {resource.title}
        </h1>
        </> : null}
        {resource.description ? (
          <p className="mt-2 text-slate-600">{resource.description}</p>
        ) : null}
      </header>

      {isMusicXmlExercise && signedMusicXmlUrl ? (
        <MusicExerciseViewer
          allowLooping={resource.allow_looping}
          allowTransposition={resource.allow_transposition}
          defaultTempoBpm={resource.default_tempo_bpm}
          defaultTransposeSemitones={resource.default_transpose_semitones}
          defaultWarmupDirection={
            resource.default_warmup_direction === "down" ? "down" : "up"
          }
          maxTempoBpm={maxLearningResourceMusicXmlTempoBpm}
          maxTransposeSemitones={resource.max_transpose_semitones}
          minTempoBpm={minLearningResourceMusicXmlTempoBpm}
          minTransposeSemitones={resource.min_transpose_semitones}
          rendererType={
            resource.musicxml_renderer === "alphatab" ? "alphatab" : "osmd"
          }
          showTitle={false}
          src={signedMusicXmlUrl}
          title={resource.title}
        />
      ) : isMusicXmlExercise ? (
        <p className="rounded-lg border border-dashed border-slate-300 px-4 py-5 text-sm text-slate-600">
          {t("exerciseUnavailable")}
        </p>
      ) : null}

      {signedAudioUrl ? (
        <section className="space-y-3 rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
          <h2 className="text-xl font-semibold text-slate-950">
            {t("audioFallback")}
          </h2>
          <audio
            className="w-full"
            controls
            preload="metadata"
            src={signedAudioUrl}
          />
        </section>
      ) : null}

      {learningResourceHasYouTube(resource.resource_type) &&
      resource.youtube_video_id ? (
        <section className="space-y-3 rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
          {isMusicXmlExercise ? (
            <h2 className="text-xl font-semibold text-slate-950">
              {t("videoExplanation")}
            </h2>
          ) : null}
          <YouTubePlayer
            videoId={resource.youtube_video_id}
            sourceUrl={resource.external_url}
            title={resource.title}
          />
          {resource.external_url ? (
            <a
              className="inline-flex min-h-11 items-center rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-800"
              href={resource.external_url}
              rel="noreferrer"
              target="_blank"
            >
              {t("watchOnYoutube")}
            </a>
          ) : null}
        </section>
      ) : null}

      {learningResourceSupportsPdf(resource.resource_type) && signedPdfUrl ? (
        <section className="space-y-3">
          {isMusicXmlExercise ? (
            <h2 className="text-xl font-semibold text-slate-950">
              {t("pdfFallback")}
            </h2>
          ) : null}
          <PdfViewer
            annotationContext={{
              annotations: initialPdfAnnotations,
              apiBaseUrl: null,
              apiUrl: `/api/o/${context.choirContext.organizationId}/learning/${resource.id}/pdf-annotations`,
              canEditShared: canEditSharedAnnotations(
                context.choirContext.role,
              ),
              organizationId: context.choirContext.organizationId,
              readOnly: false,
              userId: context.choirContext.userId,
            }}
            files={[
              {
                id: resource.id,
                signedUrl: signedPdfUrl,
                title: resource.title,
              },
            ]}
            namespace="learning"
          />
        </section>
      ) : learningResourceSupportsPdf(resource.resource_type) &&
        !isMusicXmlExercise ? (
        <p className="rounded-lg border border-dashed border-slate-300 px-4 py-5 text-sm text-slate-600">
          {t("previewUnavailable")}
        </p>
      ) : null}

      {!learningResourceHasYouTube(resource.resource_type) &&
      !learningResourceSupportsPdf(resource.resource_type) &&
      resource.external_url ? (
        <a
          className="inline-flex min-h-11 items-center rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white"
          href={resource.external_url}
          rel="noreferrer"
          target="_blank"
        >
          {t("openResource")}
        </a>
      ) : null}
    </div>
  );
}

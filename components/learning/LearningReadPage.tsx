import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/PageHeader";
import { WorkspaceEmptyState } from "@/components/workspace/Workspace";
import {
  learningResourceHasPdf,
  learningResourceHasYouTube,
  learningResourceIsMusicXmlExercise,
} from "@/lib/learning-resources";
import {
  loadVisibleLearningResources,
  type LearningReadContext,
} from "@/lib/learning/read-model";
import { YouTubePlayer } from "@/components/YouTubePlayer";
import type { LearningResource } from "@/types/database";

const categoryOrder = [
  "Reading Notes",
  "Rhythm",
  "Warmups",
  "Choir Practice",
  "Intervals",
  "Keys",
  "Dynamics",
  "Tempo",
  "Breathing",
  "Intonation",
];

const learningPathDefinitions = [
  {
    id: "notation",
    titleKey: "pathNotationTitle",
    textKey: "pathNotationText",
    categories: ["Reading Notes", "Keys", "Dynamics", "Tempo"],
  },
  {
    id: "rhythm",
    titleKey: "pathRhythmTitle",
    textKey: "pathRhythmText",
    categories: ["Rhythm"],
  },
  {
    id: "warmups",
    titleKey: "pathWarmupsTitle",
    textKey: "pathWarmupsText",
    categories: ["Warmups", "Choir Practice", "Breathing", "Intervals", "Intonation"],
  },
] as const;

export type LearningReadNavigation = Readonly<{
  detailHref: (resourceSlug: string) => string;
  listHref: (filter?: { category?: string; path?: string; q?: string }) => string;
}>;

const primaryActionClass =
  "inline-flex min-h-11 items-center rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white";
const secondaryActionClass =
  "inline-flex min-h-11 items-center rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-800";

export async function LearningReadPage({
  context,
  navigation,
  requestedCategory,
  requestedPath,
  requestedQuery,
}: {
  context: LearningReadContext;
  navigation: LearningReadNavigation;
  requestedCategory?: string;
  requestedPath?: string;
  requestedQuery?: string;
}) {
  const t = await getTranslations("learning");
  const guided = await getTranslations("guidedPractice");
  const resources = await loadVisibleLearningResources(context);
  const query = (requestedQuery ?? "").trim().toLowerCase();
  const categories = categoryOrder.filter((item) =>
    resources.some((resource) => resource.category === item),
  );
  const firstStepResources = resources.filter(
    (resource) => resource.is_first_step,
  );
  const learningPaths = learningPathDefinitions.map((item) => ({
    ...item,
    title: t(item.titleKey),
    text: t(item.textKey),
  }));
  const selectedLearningPath = learningPaths.find(
    (item) => item.id === requestedPath,
  );
  const selectedCategories: readonly string[] | null = requestedCategory
    ? [requestedCategory]
    : selectedLearningPath?.categories ?? null;
  const visibleResources = resources.filter((resource) => {
    const matchesCategory =
      !selectedCategories || selectedCategories.includes(resource.category);
    const matchesQuery =
      !query ||
      resource.title.toLowerCase().includes(query) ||
      resource.description?.toLowerCase().includes(query) ||
      resource.category.toLowerCase().includes(query);

    return matchesCategory && matchesQuery;
  });

  return (
    <div className="space-y-5 sm:space-y-8">
      <PageHeader title={t("title")}>
        <p className="text-slate-600">{t("description")}</p>
      </PageHeader>

      <section className="grid gap-1.5 sm:gap-3 md:grid-cols-3">
        {learningPaths.map((learningPath) => (
          <Link
            aria-current={selectedLearningPath?.id === learningPath.id ? "page" : undefined}
            className="group rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface-muted)] p-3 hover:border-[var(--workspace-border-strong)] aria-[current=page]:bg-[var(--workspace-accent-soft)] sm:p-4"
            href={navigation.listHref({ path: learningPath.id })}
            key={learningPath.id}
          >
            <h2 className="font-semibold text-slate-950">
              {learningPath.title}
            </h2>
            <p className="mt-1 hidden text-sm leading-6 text-slate-600 group-aria-[current=page]:block sm:block">
              {learningPath.text}
            </p>
          </Link>
        ))}
      </section>

      <section className="space-y-4 rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface-muted)] p-4">
        <form
          action={navigation.listHref()}
          className="grid gap-3 sm:grid-cols-[1fr_auto]"
        >
          {requestedCategory ? (
            <input
              name="category"
              type="hidden"
              value={requestedCategory}
            />
          ) : null}
          {!requestedCategory && selectedLearningPath ? (
            <input
              name="path"
              type="hidden"
              value={selectedLearningPath.id}
            />
          ) : null}
          <input
            className="min-h-11 rounded-lg border border-slate-300 bg-white px-4 text-base outline-none focus:border-slate-500"
            defaultValue={requestedQuery ?? ""}
            name="q"
            placeholder={t("searchPlaceholder")}
          />
          <button className="min-h-11 rounded-lg bg-teal-700 px-5 py-2 font-semibold text-white">
            {t("search")}
          </button>
        </form>
        <div className="flex flex-wrap gap-1">
          <CategoryLink
            active={!requestedCategory && !selectedLearningPath}
            href={navigation.listHref()}
            label={t("all")}
          />
          {categories.map((item) => (
            <CategoryLink
              active={requestedCategory === item}
              href={navigation.listHref({ category: item })}
              key={item}
              label={item === "Choir Practice" ? guided("types.exercise") : item}
            />
          ))}
        </div>
      </section>

      {!requestedCategory &&
      !selectedLearningPath &&
      !query &&
      firstStepResources.length > 0 ? (
        <section className="space-y-3">
          <h2 className="text-xl font-semibold text-slate-950">
            {t("goodFirstSteps")}
          </h2>
          <div className="space-y-3">
            {firstStepResources.map((resource) => (
              <LearningResourceCard
                compact
                detailHref={navigation.detailHref(resource.slug)}
                key={resource.id}
                resource={resource}
              />
            ))}
          </div>
        </section>
      ) : null}

      {visibleResources.length > 0 ? (
        <section className="space-y-3">
          <div className="flex items-end justify-between gap-3">
            <h2 className="text-xl font-semibold text-slate-950">
              {requestedCategory
                ? requestedCategory
                : selectedLearningPath
                  ? selectedLearningPath.title
                  : query
                    ? t("searchResults")
                    : t("allResources")}
            </h2>
            <p className="text-sm text-slate-500">
              {t("resourceCount", { count: visibleResources.length })}
            </p>
          </div>
          {visibleResources.map((resource) => (
            <LearningResourceCard
              detailHref={navigation.detailHref(resource.slug)}
              key={resource.id}
              resource={resource}
            />
          ))}
        </section>
      ) : (
        <WorkspaceEmptyState icon="bookOpen">
          {t("noResources")}
        </WorkspaceEmptyState>
      )}
    </div>
  );
}

function CategoryLink({
  active,
  href,
  label,
}: {
  active: boolean;
  href: string;
  label: string;
}) {
  return (
    <Link
      className={`shrink-0 rounded-lg border px-3 py-2 text-sm font-semibold ${
        active
          ? "border-slate-200 bg-slate-200 text-slate-950"
          : "border-slate-200 bg-white text-slate-700"
      }`}
      href={href}
    >
      {label}
    </Link>
  );
}

async function LearningResourceCard({
  compact = false,
  detailHref,
  resource,
}: {
  compact?: boolean;
  detailHref: string;
  resource: LearningResource;
}) {
  const t = await getTranslations("learning");
  const guided = await getTranslations("guidedPractice");
  const meta = [
    resource.category === "Choir Practice" ? guided("types.exercise") : resource.category,
    resource.difficulty ?? "beginner",
    resource.estimated_minutes ? `${resource.estimated_minutes} min` : null,
  ].filter(Boolean);

  const card = (
    <article className="space-y-4 rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-4 shadow-[var(--workspace-shadow)]">
      <div>
        <h2 className="text-xl font-semibold text-slate-950">
          {resource.title}
        </h2>
        <p className="mt-1 text-sm text-slate-500">{meta.join(" - ")}</p>
        {resource.description ? (
          <p
            className={`text-sm leading-6 text-slate-600 ${compact ? "mt-2" : "mt-3"}`}
          >
            {resource.description}
          </p>
        ) : null}
      </div>
      {compact ? (
        <span className={primaryActionClass}>{t("startLearning")}</span>
      ) : (
        <ResourceAction detailHref={detailHref} resource={resource} />
      )}
    </article>
  );

  return compact ? (
    <Link
      className="group block rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-teal-700 focus-visible:ring-offset-2"
      href={detailHref}
    >
      {card}
    </Link>
  ) : (
    card
  );
}

async function ResourceAction({
  detailHref,
  resource,
}: {
  detailHref: string;
  resource: LearningResource;
}) {
  const t = await getTranslations("learning");
  if (learningResourceIsMusicXmlExercise(resource.resource_type)) {
    return (
      <Link className={primaryActionClass} href={detailHref}>
        {t("startExercise")}
      </Link>
    );
  }

  if (learningResourceHasYouTube(resource.resource_type)) {
    return (
      <div className="space-y-3">
        {resource.youtube_video_id ? (
          <YouTubePlayer
            videoId={resource.youtube_video_id}
            sourceUrl={resource.external_url}
            title={resource.title}
          />
        ) : null}
        {resource.external_url ? (
          <a
            className={secondaryActionClass}
            href={resource.external_url}
            rel="noreferrer"
            target="_blank"
          >
            {t("watchOnYoutube")}
          </a>
        ) : null}
        {learningResourceHasPdf(resource.resource_type) ? (
          <PdfAction detailHref={detailHref} resource={resource} />
        ) : null}
      </div>
    );
  }

  if (learningResourceHasPdf(resource.resource_type)) {
    return <PdfAction detailHref={detailHref} resource={resource} />;
  }

  if (resource.external_url) {
    return (
      <a
        className={primaryActionClass}
        href={resource.external_url}
        rel="noreferrer"
        target="_blank"
      >
        {t("openResource")}
      </a>
    );
  }

  return null;
}

async function PdfAction({
  detailHref,
  resource,
}: {
  detailHref: string;
  resource: LearningResource;
}) {
  const t = await getTranslations("learning");

  return resource.file_path ? (
    <Link className={primaryActionClass} href={detailHref}>
      {t("startLearning")}
    </Link>
  ) : (
    <p className="text-sm text-slate-500">{t("pdfUnavailable")}</p>
  );
}

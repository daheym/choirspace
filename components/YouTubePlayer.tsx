"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { youtubeEmbedUrl } from "@/lib/youtube";

export function YouTubePlayer({
  videoId,
  sourceUrl,
  title,
}: {
  videoId: string;
  sourceUrl: string | null;
  title: string;
}) {
  const t = useTranslations("externalVideo");
  const src = youtubeEmbedUrl(videoId, sourceUrl);
  const [loaded, setLoaded] = useState<string | null>(null);

  // Avoid third-party requests, including thumbnails, until this player
  // is requested. Never share that choice across videos or browser sessions.
  if (loaded !== src) {
    return (
      <div className="flex flex-col items-start gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4">
        <p className="max-w-prose text-sm leading-6 text-slate-700">{t("explanation")}</p>
        <button
          aria-label={t("loadTitle", { title })}
          className="inline-flex min-h-11 items-center rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800"
          onClick={() => setLoaded(src)}
          type="button"
        >
          {t("load")}
        </button>
      </div>
    );
  }

  return (
    <div className="aspect-video min-h-[200px] overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
      <iframe
        allow="encrypted-media; picture-in-picture; web-share"
        allowFullScreen
        className="h-full w-full"
        referrerPolicy="strict-origin-when-cross-origin"
        src={src}
        title={title}
      />
    </div>
  );
}

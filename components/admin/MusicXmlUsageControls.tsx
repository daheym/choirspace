"use client";

import { useState, useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";

const subscribeToHydration = () => () => {};
const clientReady = () => true;
const serverReady = () => false;

export function MusicXmlUsageControls({
  form,
  sheetMusic = true,
  playback = true,
  scoreFollowing = false,
}: Readonly<{
  form?: string;
  sheetMusic?: boolean;
  playback?: boolean;
  scoreFollowing?: boolean;
}>) {
  const t = useTranslations("admin");
  const ready = useSyncExternalStore(subscribeToHydration, clientReady, serverReady);
  const [usage, setUsage] = useState({
    sheetMusic: !scoreFollowing && sheetMusic,
    playback: !scoreFollowing && playback,
    scoreFollowing,
  });

  function changeUsage(key: keyof typeof usage, checked: boolean) {
    setUsage((current) => {
      if (key === "scoreFollowing") {
        return checked
          ? { sheetMusic: false, playback: false, scoreFollowing: true }
          : { ...current, scoreFollowing: false };
      }
      return { ...current, [key]: checked, ...(checked ? { scoreFollowing: false } : {}) };
    });
  }

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        {([
          ["sheetMusic", "is_sheet_music", "musicXmlInlineSheetMusic"],
          ["playback", "is_musicxml_playback", "musicXmlGeneratedPlayback"],
          ["scoreFollowing", "is_musicxml_score_following", "musicXmlScoreFollowingPlayer"],
        ] as const).map(([key, name, label]) => (
          <label className="flex min-h-12 items-center gap-3 rounded-lg border border-slate-200 bg-white p-3 text-sm font-semibold text-slate-800" key={key}>
            <input
              checked={usage[key]}
              className="h-5 w-5 shrink-0 accent-teal-700"
              disabled={!ready}
              form={form}
              name={name}
              onChange={(event) => changeUsage(key, event.target.checked)}
              type="checkbox"
            />
            {t(label)}
          </label>
        ))}
      </div>
      <p className="text-sm text-slate-600">{t("musicXmlScoreFollowingPlayerHelp")}</p>
    </div>
  );
}

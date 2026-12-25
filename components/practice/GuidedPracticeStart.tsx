"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { generatePracticeSession, sessionQuery, SESSION_DEFAULTS, SESSION_DURATIONS, type PracticeSessionMinutes, type PracticeRecency, type PracticeSessionItem } from "@/lib/practice/session";
import type { GuidedPracticeSettings } from "@/lib/practice/session-settings";
import { generatePracticeFlow, flowFingerprint, flowSessionQuery } from "@/lib/practice/session-flow";

export function readPracticeRecency(scope: string): PracticeRecency[] {
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(`practice-recency:${scope}`) ?? "[]");
    return Array.isArray(value) ? value.filter((entry): entry is PracticeRecency =>
      entry && typeof entry.id === "string" && typeof entry.at === "number" && typeof entry.skipped === "boolean").slice(-SESSION_DEFAULTS.historyLimit) : [];
  } catch { return []; }
}

export function GuidedPracticeStart({ candidates, href, scope, onStart, defaultMinutes = 10, preferVariety = true, settings }: {
  candidates: readonly PracticeSessionItem[]; href: string; scope: string;
  onStart?: (items: PracticeSessionItem[]) => void;
  defaultMinutes?: number; preferVariety?: boolean; settings?: GuidedPracticeSettings;
}) {
  const t = useTranslations("guidedPractice");
  const router = useRouter();
  const [minutes, setMinutes] = useState(defaultMinutes);
  const [starting, setStarting] = useState(false);
  const flow = settings?.version === 2 || settings?.version === 3 ? settings : null;
  const choices: readonly number[] = flow?.allowedMinutes ?? SESSION_DURATIONS;
  const selectedMinutes = choices.includes(minutes) ? minutes : defaultMinutes;
  const preview = flow ? generatePracticeFlow(candidates, flow, selectedMinutes, { random: () => 0 }) : null;
  const empty = preview ? !preview.length : !candidates.length;
  return <section className="space-y-3">
    <h2 className="text-xl font-semibold">{t("title")}</h2>
    <div className="space-y-4 rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface-muted)] p-4 sm:p-5">
      <p className="text-sm leading-6 text-slate-600">{t("description")}</p>
    <div className="flex flex-wrap items-end gap-3">
    <fieldset className="min-w-0 max-sm:w-full">
      <legend className="mb-2 text-sm font-medium">{t("timeQuestion")}</legend>
      <div className="flex flex-wrap gap-2">
      {choices.map(value => <label key={value} className="flex min-h-11 cursor-pointer items-center justify-center gap-1 rounded-lg border border-slate-300 px-1 text-sm max-sm:grow sm:gap-2 sm:px-3 sm:text-base">
        <input type="radio" name="practice-duration" checked={selectedMinutes === value} onChange={() => setMinutes(value)} />
        {t("minutes", { count: value })}
      </label>)}
      </div>
    </fieldset>
    <button className="min-h-11 shrink-0 rounded-lg bg-teal-700 max-sm:w-full px-4 py-2 font-semibold text-white disabled:opacity-50" disabled={empty || starting} onClick={() => {
      const options = { history: preferVariety ? readPracticeRecency(scope) : [] };
      const items = flow ? generatePracticeFlow(candidates, flow, selectedMinutes, options) : generatePracticeSession(candidates, selectedMinutes as PracticeSessionMinutes, options);
      if (!items.length) return;
      if (onStart) onStart(items);
      else { setStarting(true); const position = { index: 0, ended: false, outcomes: "" }; router.push(`${href}?${flow ? flowSessionQuery(items, position, { minutes: selectedMinutes, fingerprint: flowFingerprint(flow) }) : sessionQuery(items.map(item => item.id), position)}`); }
    }}>{t(starting ? "loading" : "start")}</button>
    </div>
    {empty ? <p className="text-sm text-slate-600">{t("empty")}</p> : null}
    </div>
  </section>;
}

"use client";

import { useEffect, useRef, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { advanceSession, sessionQuery, SESSION_DEFAULTS, type PracticeSessionItem, type SessionPosition } from "@/lib/practice/session";
import { readPracticeRecency } from "./GuidedPracticeStart";
import { flowSessionQuery, type PracticeFlowState } from "@/lib/practice/session-flow";

export function PracticeSessionShell({ items, position, scope, exitHref, children, onNavigate, flow }: {
  items: readonly PracticeSessionItem[]; position: SessionPosition; scope: string;
  exitHref: string; children: ReactNode; onNavigate?: (position: SessionPosition) => void;
  flow?: PracticeFlowState;
}) {
  const t = useTranslations("guidedPractice");
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const heading = useRef<HTMLHeadingElement>(null);
  const current = items[position.index];
  const upcoming = items[position.index + 1];
  useEffect(() => { heading.current?.focus(); }, [position.index, position.ended]);
  function navigate(action: Parameters<typeof advanceSession>[1]) {
    if ((action === "next" || action === "skip") && current) {
      try {
        const history = readPracticeRecency(scope).filter(entry => entry.id !== current.id);
        history.push({ id: current.id, at: Date.now(), skipped: action === "skip" });
        sessionStorage.setItem(`practice-recency:${scope}`, JSON.stringify(history.slice(-SESSION_DEFAULTS.historyLimit)));
      } catch { /* A storage restriction must never prevent practice. */ }
    }
    const next = advanceSession(position, action, items.length);
    if (onNavigate) onNavigate(next);
    else startTransition(() => router.push(`?${flow ? flowSessionQuery(items, next, flow) : sessionQuery(items.map(item => item.id), next)}`, { scroll: false }));
  }
  const button = "min-h-11 rounded-lg border border-slate-300 px-2 py-2 text-sm font-semibold disabled:opacity-40 sm:px-4 sm:text-base";
  return <section data-testid="practice-session" className="mx-auto max-w-6xl space-y-5 pb-8" aria-busy={pending}>
    <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
      <div><p className="text-sm text-slate-600">{t("title")}</p>
        <h1 ref={heading} tabIndex={-1} className="text-xl font-semibold outline-none">{position.ended ? t("complete") : t("progress", { current: position.index + 1, total: items.length })}</h1>
      </div>
      {!position.ended ? <button className={button} disabled={pending} onClick={() => navigate("end")}>{t("end")}</button> : null}
      {!position.ended && upcoming ? <div className="min-w-0 basis-full border-l-2 border-teal-600 pl-3 text-sm">
        <p className="font-semibold text-slate-600">{t("upNext")} <span className="font-normal">· {t(`types.${upcoming.sourceType}`)}</span></p>
        <p className="mt-1 break-words text-slate-600">{upcoming.title}</p>
      </div> : null}
    </header>
    {position.ended ? <div className="space-y-4">
      <p>{t("workedOn")}</p>
      <ul className="list-inside list-disc space-y-2">{items.filter((_, index) => position.outcomes[index] === "c").map(item => <li key={item.occurrenceId ?? item.id}>{item.title}</li>)}</ul>
      {!position.outcomes.includes("c") ? <p className="text-sm text-slate-600">{t("nothingCompleted")}</p> : null}
      <div className="flex flex-wrap gap-3"><a className={button} href={exitHref}>{t("finish")}</a><button className={button} onClick={() => navigate("continue")}>{t("continue")}</button></div>
    </div> : <>
      <div><p className="text-xs font-semibold uppercase text-teal-700">{current ? t(`types.${current.sourceType}`) : t("unavailable")}</p>
        <h2 className="mt-1 text-2xl font-semibold">{current?.title}</h2>
        <p className="mt-2 text-sm text-slate-500">{flow ? t("flow.suggestedTime", { minutes: Math.floor((current?.suggestedDurationSeconds ?? 0) / 60), seconds: (current?.suggestedDurationSeconds ?? 0) % 60 }) : t("suggested", { count: (current?.suggestedDurationSeconds ?? 0) / 60 })}</p>
      </div>
      <div key={current?.occurrenceId ?? current?.id}>{children}</div>
      <nav aria-label={t("navigation")} className="sticky bottom-0 z-40 grid grid-cols-[1fr_auto_1fr] gap-1 sm:flex sm:justify-between sm:gap-2 border-t border-slate-200 bg-[var(--workspace-surface)] py-3 sm:px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <button className={button} disabled={pending || position.index === 0} onClick={() => navigate("previous")}>{t("previous")}</button>
        <div className="contents sm:flex sm:gap-2"><button className={button} disabled={pending} onClick={() => navigate("skip")}>{t("skip")}</button>
          <button className={`${button} bg-teal-700 text-white`} disabled={pending} onClick={() => navigate("next")}>{t("next")}</button></div>
      </nav>
    </>}
  </section>;
}

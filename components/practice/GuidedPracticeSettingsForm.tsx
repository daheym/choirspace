"use client";

import type { PracticeSessionItem } from "@/lib/practice/session";
import { PracticeFlowEditor } from "./PracticeFlowEditor";
import { useUnsavedChangesWarning } from "@/lib/use-unsaved-changes-warning";
import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import type { GuidedPracticeSettings } from "@/lib/practice/session-settings";
import { editablePracticeCards, type PracticeCardSettings } from "@/lib/practice/session-card-settings";

const panel = "space-y-4 rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-4 sm:p-5";
const control = "min-h-11 rounded-lg border border-slate-300 bg-white px-3 text-sm";

export function GuidedPracticeSettingsForm({ initialSettings, catalog, saveAction }: {
  initialSettings: GuidedPracticeSettings;
  catalog: readonly PracticeSessionItem[];
  saveAction: (settings: GuidedPracticeSettings) => Promise<"saved" | "invalid" | "failed">;
}) {
  const t = useTranslations("guidedPractice");
  const [settings, setSettings] = useState(() => editablePracticeCards(initialSettings, catalog));
  const [result, setResult] = useState<"saved" | "invalid" | "failed" | null>(null);
  const [pending, startTransition] = useTransition();
  const [saved, setSaved] = useState(() => JSON.stringify(editablePracticeCards(initialSettings, catalog)));
  const [newMinutes, setNewMinutes] = useState(25);
  useUnsavedChangesWarning(JSON.stringify(settings) !== saved, t("flow.unsaved"));
  function update(change: Partial<PracticeCardSettings>) {
    setSettings(current => ({ ...current, ...change }));
    setResult(null);
  }
  return <form className="max-w-4xl space-y-5" onSubmit={event => {
    event.preventDefault();
    startTransition(async () => {
      try { const result = await saveAction(settings); setResult(result); if (result === "saved") setSaved(JSON.stringify(settings)); } catch { setResult("failed"); }
    });
  }}>
    <fieldset disabled={pending} className="space-y-5">
      {initialSettings.version !== 3 ? <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{t("cards.conversion")}</p> : null}
      <section className={panel}>
        <h2 className="text-lg font-semibold">{t("settings.session")}</h2>
        <fieldset className="space-y-3"><legend className="text-sm font-medium">{t("flow.lengths")}</legend>
          <div className="flex flex-wrap gap-2">{settings.allowedMinutes?.map(minutes => <button type="button" className={control} key={minutes} disabled={settings.allowedMinutes!.length === 1}
            aria-label={t("flow.removeLength", { count: minutes })} onClick={() => {
              const allowedMinutes = settings.allowedMinutes!.filter(value => value !== minutes);
              update({ allowedMinutes, defaultMinutes: settings.defaultMinutes === minutes ? allowedMinutes[0] : settings.defaultMinutes,
                slots: settings.slots.map(slot => slot.includedMinutes === undefined ? slot :
                  { ...slot, includedMinutes: slot.includedMinutes.filter(value => value !== minutes) }) });
            }}>{t("minutes", { count: minutes })} ×</button>)}</div>
          <div className="flex flex-wrap items-end gap-2"><label className="grid gap-1 text-sm">{t("flow.newLength")}<input className={`${control} w-28`} type="number" min={5} max={60} step={1}
            value={Number.isFinite(newMinutes) ? newMinutes : ""} onChange={event => setNewMinutes(event.target.valueAsNumber)} /></label>
            <button type="button" className={control} disabled={!Number.isInteger(newMinutes) || newMinutes < 5 || newMinutes > 60 || settings.allowedMinutes?.includes(newMinutes)}
              onClick={() => update({ allowedMinutes: [...settings.allowedMinutes!, newMinutes].sort((a, b) => a - b) })}>{t("flow.addLength")}</button></div>
        </fieldset>
        <label className="flex flex-wrap items-center gap-3 text-sm font-medium">{t("settings.defaultDuration")}<select className={control} value={settings.defaultMinutes} onChange={event => update({ defaultMinutes: Number(event.target.value) })}>{settings.allowedMinutes?.map(minutes => <option key={minutes} value={minutes}>{t("minutes", { count: minutes })}</option>)}</select></label>
        <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" checked={settings.preferVariety} onChange={event => update({ preferVariety: event.target.checked })} />{t("settings.variety")}</label>
        <p className="text-sm text-slate-600">{t("settings.offline")}</p>
      </section>
      <PracticeFlowEditor settings={settings} catalog={catalog} onChange={slots => update({ slots })} />
      <div className="flex flex-wrap gap-3">
        <button className="min-h-11 rounded-lg bg-teal-700 px-4 py-2 font-semibold text-white disabled:opacity-50" type="submit">{t(pending ? "settings.saving" : "settings.save")}</button>
        <button type="button" className={control} onClick={() => { setSettings(editablePracticeCards()); setResult(null); }}>{t("settings.reset")}</button>
      </div>
    </fieldset>
    {result ? <p role={result === "saved" ? "status" : "alert"} className={`text-sm ${result === "saved" ? "text-teal-800" : "text-red-700"}`}>{t(`settings.${result}`)}</p> : null}
  </form>;
}

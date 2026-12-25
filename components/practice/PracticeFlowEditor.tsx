"use client";

import { useId, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { useDesktopLayout } from "@/components/admin/MobileDisclosure";
import { WorkspaceIcon } from "@/components/workspace/WorkspaceIcon";
import { useTranslations } from "next-intl";
import { closestCenter, DndContext, KeyboardSensor, PointerSensor, TouchSensor, useSensor, useSensors } from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { PRACTICE_SOURCE_TYPES } from "@/lib/practice/session-settings";
import { type PracticeSessionItem, type PracticeSourceType } from "@/lib/practice/session";
import { MAX_PRACTICE_CARD_ITEMS, cardIncludedAtMinutes, newPracticeCard, type PracticeCardSettings, type PracticeCard } from "@/lib/practice/session-card-settings";
import { PracticeCardContent, PracticeCardSummary } from "./PracticeCardContent";
import { generatePracticeFlow } from "@/lib/practice/session-flow";

const control = "min-h-11 min-w-0 max-w-full rounded-lg border border-slate-300 bg-white px-3 text-sm";

export function PracticeFlowEditor({ settings, catalog, onChange }: {
  settings: PracticeCardSettings; catalog: readonly PracticeSessionItem[]; onChange: (slots: PracticeCard[]) => void;
}) {
  const t = useTranslations("guidedPractice");
  const a = useTranslations("admin.ordering.accessibility");
  // dnd-kit's default counter can differ between SSR requests and hydration.
  const dndId = useId();
  const slots = settings.slots ?? [];
  const desktop = useDesktopLayout();
  const [initialIds] = useState(() => new Set(slots.map(slot => slot.id)));
  const [newType, setNewType] = useState<PracticeSourceType>("warmup");
  const [previewAt] = useState(() => Date.now());
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const label = (id: string) => { const slot = slots.find(item => item.id === id); return slot ? t(`types.${slot.sourceType}`) : ""; };
  const update = (id: string, change: Partial<PracticeCard>) => onChange(slots.map(slot => slot.id === id ? { ...slot, ...change } : slot));
  const enabled = slots.filter(slot => slot.enabled);
  return <section className="space-y-4 rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-4 sm:p-5">
    <h2 className="text-xl font-semibold">{t("flow.title")}</h2>
    <p className="text-sm text-slate-600">{t("flow.help")}</p>
    <DndContext id={dndId} sensors={sensors} collisionDetection={closestCenter} onDragEnd={({ active, over }) => {
      if (over && active.id !== over.id) onChange(arrayMove(slots, slots.findIndex(slot => slot.id === active.id), slots.findIndex(slot => slot.id === over.id)));
    }} accessibility={{ screenReaderInstructions: { draggable: a("keyboardInstructions") }, announcements: {
      onDragStart: ({ active }) => a("pickedUp", { item: label(String(active.id)) }),
      onDragOver: ({ active, over }) => over ? a("moved", { item: label(String(active.id)), position: slots.findIndex(slot => slot.id === over.id) + 1 }) : a("notOver"),
      onDragEnd: ({ active, over }) => a("dropped", { item: label(String(active.id)), position: slots.findIndex(slot => slot.id === (over?.id ?? active.id)) + 1 }),
      onDragCancel: ({ active }) => a("cancelled", { item: label(String(active.id)) }),
    } }}>
      <SortableContext items={slots.map(slot => slot.id)} strategy={verticalListSortingStrategy}>
        <ol className="space-y-3">{slots.map((slot, index) => <FlowRow defaultExpanded={desktop || !initialIds.has(slot.id)} key={slot.id} id={slot.id} label={t("flow.movePart", { count: index + 1 })}
          title={<>{t("flow.part", { count: index + 1 })}<span className="block text-sm font-normal text-slate-600">{t(`types.${slot.sourceType}`)}</span>
            <span className="block text-xs font-normal text-slate-500">{slot.includedMinutes === undefined ? t("flow.allVersions") :
              slot.includedMinutes.length ? t("flow.selectedVersions", { versions: slot.includedMinutes.map(count => t("minutes", { count })).join(", ") }) : t("flow.noVersions")}</span></>}
          collapsedTime={Number.isFinite(slot.suggestedSeconds) && slot.suggestedSeconds > 0
            ? t("flow.time", { minutes: Math.floor(slot.suggestedSeconds / 60), seconds: slot.suggestedSeconds % 60 }) : null}
          enabled={slot.enabled} enabledLabel={t("cards.enabled")} onEnabledChange={enabled => update(slot.id, { enabled })}>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="grid min-w-0 grid-cols-1 gap-1 text-sm">{t("flow.type")}<select className={control} value={slot.sourceType} onChange={event => {
                    const sourceType = event.target.value as PracticeSourceType;
                    update(slot.id, { ...newPracticeCard(slot.id, sourceType), enabled: slot.enabled, includedMinutes: slot.includedMinutes });
                  }}>{PRACTICE_SOURCE_TYPES.map(type => <option key={type} value={type}>{t(`types.${type}`)}</option>)}</select></label>
                  <label className="grid gap-1 text-sm">{t("flow.suggestedMinutes")}<input className={control} type="number" required min={0.5} max={60} step={0.5}
                    value={Number.isFinite(slot.suggestedSeconds) ? slot.suggestedSeconds / 60 : ""} onChange={event => update(slot.id, { suggestedSeconds: event.target.valueAsNumber * 60 })} /></label>
                  <div className="grid gap-1 text-sm">
                    <label className="grid gap-1">{t("cards.itemCount")}<input className={control} type="number" required min={1} max={MAX_PRACTICE_CARD_ITEMS} step={1} aria-describedby={`${dndId}-${slot.id}-item-count-help`}
                      value={Number.isFinite(slot.itemCount) ? slot.itemCount : ""} onChange={event => update(slot.id, { itemCount: event.target.valueAsNumber })} /></label>
                    <p id={`${dndId}-${slot.id}-item-count-help`} className="text-xs text-slate-600">{t("cards.itemCountHelp")}</p>
                  </div>
                </div>
                <fieldset className="space-y-1" aria-describedby={`${dndId}-${slot.id}-versions-help`}>
                  <legend className="text-sm font-medium">{t("flow.versions")}</legend>
                  <p id={`${dndId}-${slot.id}-versions-help`} className="text-sm text-slate-600">{t("flow.versionsHelp")}</p>
                  <label className="flex min-h-11 items-center gap-2 text-sm">
                    <input type="checkbox" checked={slot.includedMinutes === undefined} onChange={event => update(slot.id,
                      { includedMinutes: event.target.checked ? undefined : [...settings.allowedMinutes] })} />{t("flow.allVersions")}
                  </label>
                  <div className="flex flex-wrap gap-x-4">{settings.allowedMinutes.map(minutes => <label key={minutes} className="flex min-h-11 items-center gap-2 text-sm">
                    <input type="checkbox" checked={slot.includedMinutes === undefined || slot.includedMinutes.includes(minutes)} onChange={event => {
                      const included = slot.includedMinutes ?? settings.allowedMinutes;
                      update(slot.id, { includedMinutes: event.target.checked ? [...included, minutes].sort((a, b) => a - b) : included.filter(value => value !== minutes) });
                    }} />{t("minutes", { count: minutes })}
                  </label>)}</div>
                  {slot.includedMinutes?.length === 0 ? <p className="text-sm text-amber-800">{t("flow.noVersions")}</p> : null}
                </fieldset>
                <PracticeCardContent key={`${slot.id}-${slot.sourceType}`} slot={slot} catalog={catalog} onChange={change => update(slot.id, change)} />
            <div className="flex flex-wrap gap-2">
              <button type="button" className={control} disabled={!index} onClick={() => onChange(arrayMove(slots, index, index - 1))}>{t("flow.up")}</button>
              <button type="button" className={control} disabled={index === slots.length - 1} onClick={() => onChange(arrayMove(slots, index, index + 1))}>{t("flow.down")}</button>
              <button type="button" className={control} disabled={slots.length >= 24} onClick={() => onChange([...slots.slice(0, index + 1), { ...slot, id: crypto.randomUUID() }, ...slots.slice(index + 1)])}>{t("flow.duplicate")}</button>
              <button type="button" className={control} onClick={() => onChange(slots.filter(value => value.id !== slot.id))}>{t("flow.remove")}</button>
            </div>
        </FlowRow>)}</ol>
      </SortableContext>
    </DndContext>
    <div className="flex flex-wrap gap-2">
      <label className="grid gap-1 text-sm">{t("flow.addType")}<select className={control} value={newType} onChange={event => setNewType(event.target.value as PracticeSourceType)}>
        {PRACTICE_SOURCE_TYPES.map(type => <option key={type} value={type}>{t(`types.${type}`)}</option>)}
      </select></label>
      <button type="button" className={`${control} self-end`} disabled={slots.length >= 24} onClick={() => onChange([...slots, newPracticeCard(crypto.randomUUID(), newType)])}>{t("flow.add")}</button>
    </div>
    {!enabled.length ? <p className="text-sm text-amber-800">{t("flow.empty")}</p> : null}
    <h3 className="font-semibold">{t("flow.preview")}</h3>
    <p className="text-sm text-slate-600">{t("flow.previewHelp")}</p>
    <div className="grid gap-3 sm:grid-cols-2">{settings.allowedMinutes?.map(minutes => {
      const included = enabled.filter(slot => cardIncludedAtMinutes(slot, minutes));
      const valid = included.every(slot => Number.isFinite(slot.suggestedSeconds) && slot.suggestedSeconds > 0 && Number.isInteger(slot.itemCount) && slot.itemCount >= 1 && slot.itemCount <= MAX_PRACTICE_CARD_ITEMS);
      const preview = valid ? generatePracticeFlow(catalog, settings, minutes, { random: () => 0, now: previewAt, adminPreview: true }) : [];
      return <div key={minutes} data-testid={`flow-preview-${minutes}`} className="rounded-lg border border-slate-200 p-3">
        <h4 className="font-semibold">{t("minutes", { count: minutes })}</h4>
        {!preview.length ? <p className="mt-2 text-sm text-amber-800">{t("flow.emptyVersion")}</p> : null}
        <ol className="mt-2 space-y-2">{included.map(slot => {
          const items = preview.filter(item => item.occurrenceId === slot.id || item.occurrenceId?.startsWith(`${slot.id}:`));
          const seconds = items[0]?.suggestedDurationSeconds;
          return <li key={slot.id} className="text-sm">
          <span>{t("flow.part", { count: slots.findIndex(value => value.id === slot.id) + 1 })}: {t(`types.${slot.sourceType}`)}</span>
          <PracticeCardSummary slot={slot} catalog={catalog} />
          {seconds !== undefined ? <span className="block text-slate-600">{t("cards.itemTime", { count: items.length, minutes: Math.floor(seconds / 60), seconds: seconds % 60 })}</span> : null}
          {seconds !== undefined && seconds < 30 ? <span className="block text-amber-800">{t("flow.short")}</span> : null}
        </li>; })}</ol>
      </div>;
    })}</div>
  </section>;
}

function FlowRow({ defaultExpanded, id, label, title, collapsedTime, enabled, enabledLabel, onEnabledChange, children }: {
  defaultExpanded: boolean; id: string; label: string; title: ReactNode; collapsedTime: string | null; enabled: boolean; enabledLabel: string;
  onEnabledChange: (enabled: boolean) => void; children: ReactNode;
}) {
  const [override, setExpanded] = useState<boolean>();
  const expanded = override ?? defaultExpanded;
  const panelId = useId();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  return <li ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className={`grid ${expanded ? "grid-cols-[44px_minmax(0,1fr)]" : "grid-cols-1"} rounded-lg border border-slate-200 bg-white ${isDragging ? "relative z-10 opacity-80" : ""}`}>
    <button type="button" {...attributes} {...listeners} hidden={!expanded} aria-label={label} className="touch-none rounded-l-lg border-r border-slate-200 bg-slate-50 text-xl">⠿</button>
    <div className="min-w-0 p-3" data-testid="flow-slot">
      <div className="flex flex-col items-start justify-between gap-x-4 gap-y-1 sm:flex-row">
        <button type="button" aria-expanded={expanded} aria-controls={panelId} onClick={() => setExpanded(!expanded)}
          className="flex min-h-11 min-w-0 items-center [overflow-wrap:anywhere] sm:flex-1 gap-2 rounded-lg text-left font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700">
          <WorkspaceIcon name="chevronRight" className={`size-5 shrink-0 text-slate-600 transition-transform ${expanded ? "rotate-90" : ""}`} />
          <span>{title}{!expanded && collapsedTime ? <span className="block text-xs font-normal tabular-nums text-slate-500">{collapsedTime}</span> : null}</span>
        </button>
        <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm max-sm:pl-7">
          <input type="checkbox" checked={enabled} onChange={event => onEnabledChange(event.target.checked)} />
          <span>{enabledLabel}</span>
        </label>
      </div>
      <div id={panelId} hidden={!expanded} className="mt-3 space-y-3" onInvalidCapture={() => {
        // Reveal invalid fields before the browser attempts to focus them.
        flushSync(() => setExpanded(true));
      }}>{children}</div>
    </div>
  </li>;
}

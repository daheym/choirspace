"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { PIECE_CATEGORIES, PIECE_STATUSES } from "@/lib/pieces";
import { ASSIGNMENT_MODES, PRACTICE_CATEGORIES } from "@/lib/practice/session-settings";
import { learningPracticeType, type PracticeSessionItem } from "@/lib/practice/session";
import { cardCandidates, cardSelectedCategories, type PracticeCard } from "@/lib/practice/session-card-settings";

const control = "min-h-11 w-full min-w-0 max-w-full rounded-lg border border-slate-300 bg-white px-3 text-sm";
const toggle = <T,>(values: readonly T[], value: T) => values.includes(value) ? values.filter(item => item !== value) : [...values, value];

function useCategoryLabel() {
  const t = useTranslations("guidedPractice");
  return (category: string) => {
    const index = PRACTICE_CATEGORIES.findIndex(value => value === category);
    const pieceIndex = PIECE_CATEGORIES.findIndex(value => value === category);
    return index >= 0 ? t(`settings.categories.${index}`) : pieceIndex >= 0 ? t(`cards.songCategories.${pieceIndex}`) : category;
  };
}

export function PracticeCardSummary({ slot, catalog }: { slot: PracticeCard; catalog: readonly PracticeSessionItem[] }) {
  const t = useTranslations("guidedPractice");
  const categoryLabel = useCategoryLabel();
  const [previewAt] = useState(() => Date.now());
  const count = cardCandidates(catalog, slot, previewAt, true).length;
  return <div className="space-y-1 text-sm text-slate-600" data-testid="card-summary">
    <p>{slot.mode === "selected" ? t("cards.selectedSummary", { count: slot.sourceIds.length, items: slot.itemCount }) :
      slot.mode === "category" ? t("cards.categorySummary", { items: slot.itemCount, category: cardSelectedCategories(slot).map(categoryLabel).join(", ") || t("cards.chooseCategories") }) : t("cards.automaticSummary", { items: slot.itemCount })}</p>
    <p>{t("cards.available", { count })}</p>
    {!count ? <p className="text-amber-800">{t("cards.emptyPool")}</p> : null}
  </div>;
}

export function PracticeCardContent({ slot, catalog, onChange }: {
  slot: PracticeCard; catalog: readonly PracticeSessionItem[]; onChange: (change: Partial<PracticeCard>) => void;
}) {
  const t = useTranslations("guidedPractice");
  const categoryLabel = useCategoryLabel();
  const learning = ["warmup", "exercise", "theory"].includes(slot.sourceType);
  const linked = slot.sourceType === "passage" || slot.sourceType === "assignment";
  const categories = slot.sourceType === "piece" ? [...PIECE_CATEGORIES] :
    [...new Set([...PRACTICE_CATEGORIES, ...catalog.flatMap(item => item.learningCategory ? [item.learningCategory] : []), ...(slot.categories ?? []), ...cardSelectedCategories(slot)])]
      .filter(category => learningPracticeType(category) === slot.sourceType);
  const options = catalog.filter(item => item.sourceType === slot.sourceType);
  const pieces = [...new Map(catalog.flatMap(item => item.pieceId ? [[item.pieceId, {
    id: item.pieceId, title: item.pieceTitle ?? item.title, status: item.pieceStatus,
  }] as const] : [])).values()];
  const selectedOptions = options.map(item => ({ id: item.sourceId, title: item.title, subtitle: item.sourceType !== "piece" ? item.pieceTitle : undefined, status: item.pieceStatus }));
  return <div className="space-y-3">
    <label className="grid gap-1 text-sm">{t("cards.selection")}<select className={control} value={slot.mode} onChange={event => {
      const mode = event.target.value as PracticeCard["mode"];
      onChange({ mode, sourceIds: [], category: null, selectedCategories: mode === "category" ? categories.slice(0, 1) : [],
        pieceStatuses: mode === "selected" ? [...PIECE_STATUSES] : ["in_progress", "ready"],
        pieceIds: null, statusExceptionPieceIds: [], categories: null });
    }}>
      <option value="automatic">{t("cards.automatic")}</option>
      <option value="selected">{t(slot.sourceType === "piece" ? "cards.selectedSongs" : "cards.selectedItems")}</option>
      {learning || slot.sourceType === "piece" ? <option value="category">{t(slot.sourceType === "piece" ? "cards.songCategory" : "cards.learningCategory")}</option> : null}
    </select></label>
    {slot.mode === "category" ? <fieldset className="space-y-1">
      <legend className="text-sm font-medium">{t("cards.categories")}</legend>
      <p className="text-sm text-slate-600">{t("cards.categoriesHelp")}</p>
      <div className="flex flex-wrap gap-x-4">{categories.map(category => <label key={category} className="flex min-h-11 items-center gap-2 text-sm">
        <input type="checkbox" checked={cardSelectedCategories(slot).includes(category)} onChange={() => onChange({ category: null, selectedCategories: toggle(cardSelectedCategories(slot), category) })} />{categoryLabel(category)}
      </label>)}</div>
      {!cardSelectedCategories(slot).length ? <p role="alert" className="text-sm text-amber-800">{t("cards.chooseCategories")}</p> : null}
    </fieldset> : null}
    {slot.mode === "selected" ? <ContentChoices options={selectedOptions} selected={slot.sourceIds} onChange={sourceIds => onChange({ sourceIds })} /> : null}
    {!learning && (slot.mode !== "selected" || slot.pieceStatuses.length !== PIECE_STATUSES.length) ? <fieldset>
      <legend className="text-sm font-medium">{t("settings.status")}</legend>
      <div className="flex flex-wrap gap-x-4">{PIECE_STATUSES.map(status => <label key={status} className="flex min-h-11 items-center gap-2 text-sm">
        <input type="checkbox" checked={slot.pieceStatuses.includes(status)} onChange={() => onChange({ pieceStatuses: toggle(slot.pieceStatuses, status) })} />{t(`settings.statuses.${status}`)}
      </label>)}</div>
    </fieldset> : null}
    {slot.sourceType === "assignment" ? <div className="space-y-2">
      <label className="grid gap-1 text-sm">{t("settings.assignmentSelection")}<select className={control} value={slot.assignments} onChange={event => onChange({ assignments: event.target.value as PracticeCard["assignments"] })}>
        {ASSIGNMENT_MODES.map(mode => <option key={mode} value={mode}>{t(`settings.assignmentModes.${mode}`)}</option>)}
      </select></label>
      {slot.assignments === "due" ? <label className="grid gap-1 text-sm">{t("settings.dueWithinDays")}<input className={control} type="number" min={0} max={30} required value={Number.isFinite(slot.dueWithinDays) ? slot.dueWithinDays : ""} onChange={event => onChange({ dueWithinDays: event.target.valueAsNumber })} /><span className="text-slate-600">{t("settings.dueHelp")}</span></label> : null}
    </div> : null}
    {linked || slot.pieceIds !== null ? <details open={slot.pieceIds !== null}>
      <summary className="cursor-pointer py-2 text-sm font-medium">{t("cards.linkedSongs")}</summary>
      <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={slot.pieceIds === null} onChange={event => onChange({ pieceIds: event.target.checked ? null : [] })} />{t("settings.allPieces")}</label>
      {slot.sourceType === "assignment" ? <p className="text-sm text-slate-600">{t("cards.generalAssignments")}</p> : null}
      {slot.pieceIds !== null ? <ContentChoices options={pieces} selected={slot.pieceIds} onChange={pieceIds => onChange({ pieceIds })} searchLabel={t("settings.searchPieces")} /> : null}
    </details> : null}
    {learning && slot.categories !== null ? <fieldset>
      <legend className="text-sm font-medium">{t("cards.inheritedCategories")}</legend>
      {categories.map(category => <label key={category} className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={slot.categories!.includes(category)} onChange={() => onChange({ categories: toggle(slot.categories!, category) })} />{categoryLabel(category)}</label>)}
      <button type="button" className={control} onClick={() => onChange({ categories: null })}>{t("settings.allCategories")}</button>
    </fieldset> : null}
    {slot.statusExceptionPieceIds.length > 0 && !learning ? <details>
      <summary className="cursor-pointer py-2 text-sm font-medium">{t("cards.statusExceptions")}</summary>
      <p className="text-sm text-slate-600">{t("cards.statusExceptionsHelp")}</p>
      <ul className="space-y-1">{slot.statusExceptionPieceIds.map(id => <li key={id} className="flex items-center justify-between gap-2 text-sm">
        <span>{pieces.find(piece => piece.id === id)?.title ?? t("flow.unavailablePin")}</span>
        <button type="button" className={control} onClick={() => onChange({ statusExceptionPieceIds: slot.statusExceptionPieceIds.filter(value => value !== id) })}>{t("cards.removeSelection")}</button>
      </li>)}</ul>
    </details> : null}
    <PracticeCardSummary slot={slot} catalog={catalog} />
  </div>;
}

type Choice = { id: string; title: string; subtitle?: string; status?: string };
function ContentChoices({ options, selected, onChange, searchLabel }: {
  options: readonly Choice[]; selected: string[]; onChange: (ids: string[]) => void; searchLabel?: string;
}) {
  const t = useTranslations("guidedPractice");
  const [search, setSearch] = useState("");
  const query = search.trim().toLocaleLowerCase();
  const matches = options.filter(item => `${item.title} ${item.subtitle ?? ""}`.toLocaleLowerCase().includes(query));
  return <div className="space-y-2">
    {selected.length ? <div className="rounded-lg bg-teal-50 p-3">
      <p className="text-sm font-medium">{t("cards.selectedCount", { count: selected.length })}</p>
      <ul>{selected.map(id => {
        const item = options.find(item => item.id === id);
        return <li key={id} className="flex min-w-0 items-center justify-between gap-2 py-1 text-sm">
          <span className="min-w-0 break-words">{item ? <ChoiceText item={item} /> : <span className="text-amber-800">{t("flow.unavailablePin")}</span>}</span>
          <button type="button" className="min-h-11 shrink-0 rounded-lg border border-teal-200 px-3" aria-label={t("cards.removeNamed", { title: item?.title ?? t("flow.unavailablePin") })} onClick={() => onChange(selected.filter(value => value !== id))}>{t("cards.removeSelection")}</button>
        </li>;
      })}</ul>
    </div> : null}
    <label className="grid gap-1 text-sm">{searchLabel ?? t("flow.search")}<input type="search" className={control} value={search} onChange={event => setSearch(event.target.value)} /></label>
    <p role="status" className="text-sm text-slate-600">{t("cards.results", { count: matches.length })}</p>
    <ul className="max-h-64 overflow-y-auto rounded-lg border border-slate-200" data-testid="content-results">
      {matches.map(item => <li key={item.id} className="border-b border-slate-100 last:border-0"><label className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2 text-sm">
        <input type="checkbox" checked={selected.includes(item.id)} onChange={() => onChange(toggle(selected, item.id))} />
        <span className="min-w-0 break-words"><ChoiceText item={item} /></span>
      </label></li>)}
    </ul>
    {!matches.length ? <p className="text-sm text-slate-600">{t("cards.noResults")}</p> : null}
  </div>;
}

function ChoiceText({ item }: { item: Choice }) {
  const t = useTranslations("guidedPractice");
  return <>{item.title}{item.subtitle ? <span className="block text-xs text-slate-600">{item.subtitle}</span> : null}
    {item.status ? <span className="ml-2 text-xs text-slate-600">{t(`settings.statuses.${item.status}`)}</span> : null}</>;
}

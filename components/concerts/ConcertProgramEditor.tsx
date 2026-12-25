"use client";

import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useId, useMemo, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import type {
  ConcertProgramItemDraft,
  ConcertProgramItemType,
} from "@/lib/concerts/program";
import type { Piece } from "@/types/database";

type ProgramPiece = Pick<Piece, "composer" | "id" | "title">;
type FreeTextProgramItemType = Exclude<ConcertProgramItemType, "piece">;

export function ConcertProgramEditor({
  initialItems,
  pieces,
}: Readonly<{
  initialItems: readonly ConcertProgramItemDraft[];
  pieces: readonly ProgramPiece[];
}>) {
  const t = useTranslations("concertMode.admin");
  const dndId = useId();
  const [items, setItems] = useState<ConcertProgramItemDraft[]>(() => [
    ...initialItems,
  ]);
  const [pieceId, setPieceId] = useState(pieces[0]?.id ?? "");
  const [freeTextTitle, setFreeTextTitle] = useState("");
  const [freeTextType, setFreeTextType] =
    useState<FreeTextProgramItemType>("break");
  const piecesById = useMemo(
    () => new Map(pieces.map((piece) => [piece.id, piece])),
    [pieces],
  );
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  function addPiece() {
    if (!pieceId || !piecesById.has(pieceId)) return;
    setItems((current) => [
      ...current,
      {
        id: newProgramItemId(),
        isEncore: false,
        itemType: "piece",
        pieceId,
        title: null,
      },
    ]);
  }

  function addFreeTextItem() {
    const title = freeTextTitle.trim();
    if (!title) return;
    setItems((current) => [
      ...current,
      {
        id: newProgramItemId(),
        isEncore: false,
        itemType: freeTextType,
        pieceId: null,
        title,
      },
    ]);
    setFreeTextTitle("");
  }

  function move(index: number, offset: -1 | 1) {
    setItems((current) => {
      const destination = index + offset;
      if (destination < 0 || destination >= current.length) return current;
      return arrayMove(current, index, destination);
    });
  }

  function handleDragEnd(event: DragEndEvent) {
    if (!event.over || event.active.id === event.over.id) return;
    setItems((current) => {
      const from = current.findIndex((item) => item.id === event.active.id);
      const to = current.findIndex((item) => item.id === event.over?.id);
      return from < 0 || to < 0 ? current : arrayMove(current, from, to);
    });
  }

  function remove(id: string) {
    setItems((current) => current.filter((item) => item.id !== id));
  }

  function setEncore(id: string, isEncore: boolean) {
    setItems((current) =>
      current.map((item) => item.id === id ? { ...item, isEncore } : item),
    );
  }

  return (
    <fieldset className="min-w-0 space-y-3">
      <legend className="text-sm font-semibold text-slate-800">
        {t("title")}
      </legend>
      <p className="text-xs text-slate-500">{t("help")}</p>
      {items.length > 1 ? <p className="text-xs text-slate-500">{t("dragInstructions")}</p> : null}
      <input name="concert_program" type="hidden" value={JSON.stringify(items)} />

      {items.length > 0 ? (
        <DndContext
          id={dndId}
          collisionDetection={closestCenter}
          onDragEnd={handleDragEnd}
          sensors={sensors}
        >
          <SortableContext
            items={items.map((item) => item.id)}
            strategy={verticalListSortingStrategy}
          >
            <ol className="space-y-2">
              {items.map((item, index) => (
                <SortableProgramItem
                  index={index}
                  item={item}
                  itemCount={items.length}
                  key={item.id}
                  move={move}
                  piece={item.pieceId ? piecesById.get(item.pieceId) : null}
                  remove={remove}
                  setEncore={setEncore}
                />
              ))}
            </ol>
          </SortableContext>
        </DndContext>
      ) : (
        <p className="rounded-lg border border-dashed border-slate-300 px-3 py-4 text-sm text-slate-600">
          {t("empty")}
        </p>
      )}

      <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 lg:grid-cols-2">
        <div className="space-y-2">
          <label className="block text-sm font-semibold text-slate-800" htmlFor="concert-program-piece">
            {t("addPiece")}
          </label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <select
              className="min-h-11 min-w-0 rounded-lg sm:flex-1 border border-slate-300 bg-white px-3 text-sm"
              id="concert-program-piece"
              onChange={(event) => setPieceId(event.target.value)}
              value={pieceId}
            >
              {pieces.map((piece) => (
                <option key={piece.id} value={piece.id}>
                  {piece.title}
                </option>
              ))}
            </select>
            <button
              className="min-h-11 rounded-lg bg-teal-700 px-3 text-sm font-semibold text-white disabled:opacity-50"
              disabled={!pieceId}
              onClick={addPiece}
              type="button"
            >
              {t("add")}
            </button>
          </div>
        </div>
        <div className="space-y-2">
          <label className="block text-sm font-semibold text-slate-800" htmlFor="concert-program-free-text">
            {t("addFreeText")}
          </label>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(8rem,.55fr)_minmax(0,1fr)_auto]">
            <select
              aria-label={t("freeTextType")}
              className="min-h-11 min-w-0 rounded-lg border border-slate-300 bg-white px-3 text-sm"
              onChange={(event) =>
                setFreeTextType(event.target.value as FreeTextProgramItemType)
              }
              value={freeTextType}
            >
              <option value="break">{t("nonMusicalItem")}</option>
              <option value="song">{t("songWithoutScoreItem")}</option>
            </select>
            <input
              className="min-h-11 min-w-0 rounded-lg border border-slate-300 bg-white px-3 text-sm"
              id="concert-program-free-text"
              maxLength={120}
              onChange={(event) => setFreeTextTitle(event.target.value)}
              placeholder={t("freeTextPlaceholder")}
              value={freeTextTitle}
            />
            <button
              className="min-h-11 rounded-lg border border-teal-700 px-3 text-sm font-semibold text-teal-800 disabled:opacity-50"
              disabled={!freeTextTitle.trim()}
              onClick={addFreeTextItem}
              type="button"
            >
              {t("add")}
            </button>
          </div>
        </div>
      </div>
    </fieldset>
  );
}

function SortableProgramItem({
  index,
  item,
  itemCount,
  move,
  piece,
  remove,
  setEncore,
}: Readonly<{
  index: number;
  item: ConcertProgramItemDraft;
  itemCount: number;
  move: (index: number, offset: -1 | 1) => void;
  piece: ProgramPiece | null | undefined;
  remove: (id: string) => void;
  setEncore: (id: string, isEncore: boolean) => void;
}>) {
  const t = useTranslations("concertMode");
  const {
    attributes,
    isDragging,
    listeners,
    setNodeRef,
    transform,
    transition,
  } = useSortable({ id: item.id });
  const label = item.itemType === "piece"
    ? piece?.title ?? t("admin.missingPiece")
    : item.title ?? t("admin.defaultBreakTitle");
  const meta = item.itemType === "piece"
    ? piece?.composer ?? t("admin.pieceItem")
    : item.itemType === "song"
      ? t("admin.songWithoutScoreItem")
      : t("admin.nonMusicalItem");

  return (
    <li
      className={`grid grid-cols-[auto_auto_minmax(0,1fr)] items-center gap-2 rounded-lg sm:flex sm:flex-wrap border border-slate-200 bg-white p-3 ${isDragging ? "z-10 shadow-lg" : ""}`}
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
    >
      <button
        aria-label={t("admin.dragItem", { title: label })}
        className="inline-flex min-h-11 min-w-11 cursor-grab touch-none items-center justify-center rounded-md border border-slate-200 bg-slate-50 font-bold text-slate-500 active:cursor-grabbing"
        type="button"
        {...attributes}
        {...listeners}
      >
        <span aria-hidden="true">⋮⋮</span>
      </button>
      <span className="shrink-0 sm:w-7 text-sm font-semibold text-slate-500">
        {index + 1}.
      </span>
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        <span className="block font-semibold text-slate-900">{label}</span>
        <span className="block text-xs uppercase tracking-wide text-slate-500">
          {meta}
        </span>
      </span>
      {item.itemType === "piece" ? (
        <label className="col-span-2 inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-lg sm:gap-2 sm:px-2 text-sm font-medium text-slate-700">
          <input
            aria-label={t("admin.encoreForPiece", { title: label })}
            checked={item.isEncore}
            className="size-4 accent-teal-700"
            onChange={(event) => setEncore(item.id, event.target.checked)}
            type="checkbox"
          />
          {t("encore")}
        </label>
      ) : null}
      <div className="col-start-3 flex justify-end gap-1">
        <ProgramButton
          disabled={index === 0}
          label={t("admin.moveUp", { title: label })}
          onClick={() => move(index, -1)}
        >
          ↑
        </ProgramButton>
        <ProgramButton
          disabled={index === itemCount - 1}
          label={t("admin.moveDown", { title: label })}
          onClick={() => move(index, 1)}
        >
          ↓
        </ProgramButton>
        <ProgramButton
          label={t("admin.remove", { title: label })}
          onClick={() => remove(item.id)}
        >
          ×
        </ProgramButton>
      </div>
    </li>
  );
}

function ProgramButton({
  children,
  disabled = false,
  label,
  onClick,
}: Readonly<{
  children: ReactNode;
  disabled?: boolean;
  label: string;
  onClick: () => void;
}>) {
  return (
    <button
      aria-label={label}
      className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-slate-200 bg-white text-lg font-semibold text-slate-700 disabled:opacity-35"
      disabled={disabled}
      onClick={onClick}
      title={label}
      type="button"
    >
      {children}
    </button>
  );
}

function newProgramItemId() {
  return crypto.randomUUID();
}

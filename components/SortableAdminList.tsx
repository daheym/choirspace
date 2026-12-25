"use client";

import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useTranslations } from "next-intl";
import {
  useId,
  useMemo,
  useState,
  useTransition,
  type ReactNode,
} from "react";
import { moveId } from "@/lib/ordering";
import { useUnsavedChangesWarning } from "@/lib/use-unsaved-changes-warning";

export type SortableAdminItem = {
  content: ReactNode;
  id: string;
  label: string;
};

type SortableAdminListProps = {
  cancelLabel: string;
  errorMessage: string;
  instructions: string;
  items: SortableAdminItem[];
  moveLabel: string;
  onSave: (orderedIds: string[]) => Promise<void>;
  saveLabel: string;
  savedMessage: string;
  savingLabel: string;
};

export function SortableAdminList({
  ...props
}: SortableAdminListProps) {
  const itemKey = props.items.map((item) => item.id).join("|");

  return <SortableAdminListState {...props} key={itemKey} />;
}

function SortableAdminListState({
  cancelLabel,
  errorMessage,
  instructions,
  items,
  moveLabel,
  onSave,
  saveLabel,
  savedMessage,
  savingLabel,
}: SortableAdminListProps) {
  const dndId = useId();
  const ordering = useTranslations("admin.ordering");
  const accessibility = useTranslations("admin.ordering.accessibility");
  const itemById = useMemo(
    () => new Map(items.map((item) => [item.id, item])),
    [items],
  );
  const sourceIds = useMemo(() => items.map((item) => item.id), [items]);
  const [orderedIds, setOrderedIds] = useState(sourceIds);
  const [savedIds, setSavedIds] = useState(sourceIds);
  const [feedback, setFeedback] = useState<"error" | "saved" | null>(null);
  const [isPending, startTransition] = useTransition();
  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 6 },
    }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 150, tolerance: 6 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const dirty = orderedIds.some((id, index) => id !== savedIds[index]);
  useUnsavedChangesWarning(dirty, ordering("unsavedWarning"));

  function handleDragEnd(event: DragEndEvent) {
    const activeId = String(event.active.id);
    const overId = event.over ? String(event.over.id) : activeId;

    setOrderedIds((currentIds) => moveId(currentIds, activeId, overId));
    setFeedback(null);
  }

  function saveOrder() {
    const nextIds = [...orderedIds];

    startTransition(async () => {
      try {
        await onSave(nextIds);
        setSavedIds(nextIds);
        setFeedback("saved");
      } catch {
        setOrderedIds(savedIds);
        setFeedback("error");
      }
    });
  }

  function cancelChanges() {
    setOrderedIds(savedIds);
    setFeedback(null);
  }

  return (
    <div className="space-y-3">
      <p className="text-sm text-[var(--workspace-text-muted)]">{instructions}</p>
      <DndContext
        id={dndId}
        accessibility={{
          announcements: {
            onDragCancel({ active }) {
              return accessibility("cancelled", {
                item: itemById.get(String(active.id))?.label ?? String(active.id),
              });
            },
            onDragEnd({ active, over }) {
              return accessibility("dropped", {
                item: itemById.get(String(active.id))?.label ?? String(active.id),
                position: over
                  ? orderedIds.indexOf(String(over.id)) + 1
                  : orderedIds.indexOf(String(active.id)) + 1,
              });
            },
            onDragOver({ active, over }) {
              return over
                ? accessibility("moved", {
                    item:
                      itemById.get(String(active.id))?.label ?? String(active.id),
                    position: orderedIds.indexOf(String(over.id)) + 1,
                  })
                : accessibility("notOver");
            },
            onDragStart({ active }) {
              return accessibility("pickedUp", {
                item: itemById.get(String(active.id))?.label ?? String(active.id),
              });
            },
          },
          screenReaderInstructions: {
            draggable: accessibility("keyboardInstructions"),
          },
        }}
        collisionDetection={closestCenter}
        onDragEnd={handleDragEnd}
        sensors={sensors}
      >
        <SortableContext
          items={orderedIds}
          strategy={verticalListSortingStrategy}
        >
          <div className="space-y-2">
            {orderedIds.map((id) => {
              const item = itemById.get(id);

              return item ? (
                <SortableAdminListItem
                  disabled={isPending}
                  item={item}
                  key={item.id}
                  moveLabel={moveLabel}
                />
              ) : null;
            })}
          </div>
        </SortableContext>
      </DndContext>
      <div className="flex flex-wrap items-center gap-2">
        <button
          className="min-h-11 rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
          disabled={!dirty || isPending}
          onClick={saveOrder}
          type="button"
        >
          {isPending ? savingLabel : saveLabel}
        </button>
        <button
          className="min-h-11 rounded-lg border border-[var(--workspace-border-strong)] px-4 py-2 text-sm font-semibold text-[var(--workspace-text)] disabled:opacity-50"
          disabled={!dirty || isPending}
          onClick={cancelChanges}
          type="button"
        >
          {cancelLabel}
        </button>
        {feedback === "saved" ? (
          <p className="text-sm font-semibold text-emerald-700" role="status">
            {savedMessage}
          </p>
        ) : null}
        {feedback === "error" ? (
          <p className="text-sm font-semibold text-red-700" role="alert">
            {errorMessage}
          </p>
        ) : null}
      </div>
    </div>
  );
}

function SortableAdminListItem({
  disabled,
  item,
  moveLabel,
}: {
  disabled: boolean;
  item: SortableAdminItem;
  moveLabel: string;
}) {
  const {
    attributes,
    isDragging,
    listeners,
    setNodeRef,
    transform,
    transition,
  } = useSortable({
    disabled,
    id: item.id,
  });

  return (
    <div
      className={`grid grid-cols-[44px_minmax(0,1fr)] overflow-visible rounded-xl border bg-[var(--workspace-surface)] shadow-sm ${
        isDragging
          ? "z-10 border-[var(--workspace-focus)] opacity-80"
          : "border-[var(--workspace-border)]"
      }`}
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
      }}
    >
      <button
        {...attributes}
        {...listeners}
        aria-label={`${moveLabel}: ${item.label}`}
        className="flex min-h-14 touch-none cursor-grab items-center justify-center border-r border-[var(--workspace-border)] bg-[var(--workspace-surface-muted)] text-xl font-bold text-[var(--workspace-text-muted)] active:cursor-grabbing disabled:cursor-not-allowed"
        disabled={disabled}
        type="button"
      >
        <span aria-hidden="true">⠿</span>
      </button>
      <div className="min-w-0">{item.content}</div>
    </div>
  );
}

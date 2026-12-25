"use client";

import { PracticeTaskRangeFields } from "@/components/PracticeTaskRangeFields";
import { emptyTaskRange } from "@/lib/practice/task";
import { useMemo, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { saveRehearsalWrapUpAction } from "@/lib/actions/rehearsal-wrap-up";
import {
  PrivateRehearsalNotes,
  PrivateRehearsalNotesField,
} from "@/components/rehearsals/PrivateRehearsalNotes";
import { statusLabel } from "@/lib/format";
import { resolveMeasureRangeToLoop } from "@/lib/measure-maps";
import type {
  RehearsalWrapUpAssignmentDraft,
  RehearsalWrapUpDraft,
  RehearsalWrapUpSectionDraft,
} from "@/lib/rehearsal-wrap-up-core";
import type { RehearsalWrapUpModel } from "@/lib/rehearsal-wrap-up";

const inputClass =
  "mt-2 min-h-12 w-full rounded-lg border border-[var(--workspace-border-strong)] bg-[var(--workspace-surface)] px-4 text-base outline-none focus:border-[var(--workspace-focus)]";
const textAreaClass = `${inputClass} py-3`;
const secondaryButtonClass =
  "min-h-12 rounded-lg border border-[var(--workspace-border-strong)] px-4 py-2 text-sm font-semibold text-slate-800";
const primaryButtonClass =
  "min-h-12 rounded-lg bg-teal-700 px-5 py-3 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60";

type MutableWrapUpDraft = RehearsalWrapUpDraft;

export function RehearsalWrapUp({
  adminDetailHref,
  model,
  successHref,
}: {
  adminDetailHref: string;
  model: RehearsalWrapUpModel;
  successHref: string;
}) {
  const t = useTranslations("rehearsalWrapUp");
  const admin = useTranslations("admin");
  const memberHome = useTranslations("memberHome");
  const pieces = useTranslations("pieces");
  const locale = useLocale();
  const router = useRouter();
  const [step, setStep] = useState(0);
  // A refresh must never attach a newer revision to an older local draft.
  const [original] = useState(() => ({ draft: model.initialDraft, revision: model.revision }));
  const [confirmed, setConfirmed] = useState("");
  const [draft, setDraft] = useState<MutableWrapUpDraft>(() => ({
    ...model.initialDraft,
    attendance: model.initialDraft.attendance.map((row) => ({
      ...row,
      attended: row.attended ?? false,
    })),
    assignments: model.initialDraft.assignments.map((assignment) => ({
      ...assignment,
    })),
    pieceIds: [...model.initialDraft.pieceIds],
    sections: model.initialDraft.sections.map((section) => ({ ...section })),
    summary: model.initialDraft.summary,
  }));
  const [error, setError] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const pieceById = useMemo(
    () => new Map(model.pieces.map((piece) => [piece.id, piece])),
    [model.pieces],
  );
  const voiceGroupById = useMemo(
    () => new Map(model.voiceGroups.map((group) => [group.id, group])),
    [model.voiceGroups],
  );
  const attendanceCandidates = useMemo(() => {
    const voiceGroupOrder = new Map(
      model.voiceGroups.map((group, index) => [group.id, index]),
    );
    const nameCollator = new Intl.Collator(locale, {
      numeric: true,
      sensitivity: "base",
    });
    return [...model.attendanceModel.candidates].sort((left, right) => {
      const leftGroupOrder = left.voiceGroupId
        ? (voiceGroupOrder.get(left.voiceGroupId) ?? model.voiceGroups.length)
        : model.voiceGroups.length + 1;
      const rightGroupOrder = right.voiceGroupId
        ? (voiceGroupOrder.get(right.voiceGroupId) ?? model.voiceGroups.length)
        : model.voiceGroups.length + 1;
      if (leftGroupOrder !== rightGroupOrder) {
        return leftGroupOrder - rightGroupOrder;
      }

      const nameComparison = nameCollator.compare(
        left.displayName ?? "",
        right.displayName ?? "",
      );
      return nameComparison || left.userId.localeCompare(right.userId);
    });
  }, [locale, model.attendanceModel.candidates, model.voiceGroups]);
  const attendanceGroups = useMemo(() => {
    const groups = model.voiceGroups
      .map((group) => ({
        id: group.id,
        name: group.name,
        candidates: attendanceCandidates.filter(
          (candidate) => candidate.voiceGroupId === group.id,
        ),
      }))
      .filter((group) => group.candidates.length > 0);
    const voiceGroupIds = new Set(model.voiceGroups.map((group) => group.id));
    const noVoiceGroupCandidates = attendanceCandidates.filter(
      (candidate) =>
        !candidate.voiceGroupId || !voiceGroupIds.has(candidate.voiceGroupId),
    );
    if (noVoiceGroupCandidates.length > 0) {
      groups.push({
        id: "unassigned",
        name: t("attendance.noVoiceGroup"),
        candidates: noVoiceGroupCandidates,
      });
    }
    return groups;
  }, [attendanceCandidates, model.voiceGroups, t]);
  const mapByAudioFileId = useMemo(
    () => new Map(model.measureMaps.map((map) => [map.audioFileId, map])),
    [model.measureMaps],
  );
  const steps = [
    t("steps.summary"),
    t("steps.assignments"),
    t("steps.passages"),
    t("steps.attendance"),
    t("steps.review"),
  ];

  function goNext() {
    const nextError = validateStep(step, draft);
    if (nextError) {
      setError(t(`errors.${nextError}`));
      return;
    }
    setError(null);
    setStep((current) => Math.min(current + 1, steps.length - 1));
  }

  function goBack() {
    setError(null);
    setStep((current) => Math.max(current - 1, 0));
  }

  function togglePiece(pieceId: string) {
    setError(null);
    setDraft((current) => {
      if (current.pieceIds.includes(pieceId)) {
        const used =
          current.assignments.some(
            (assignment) => assignment.pieceId === pieceId,
          ) || current.sections.some((section) => section.pieceId === pieceId);
        if (used) {
          setError(t("errors.pieceInUse"));
          return current;
        }
        return {
          ...current,
          pieceIds: current.pieceIds.filter((id) => id !== pieceId),
        };
      }

      return { ...current, pieceIds: [...current.pieceIds, pieceId] };
    });
  }

  function addAssignment() {
    const nextRehearsal = model.nextRehearsal;
    setDraft((current) => ({
      ...current,
      assignments: [
        ...current.assignments,
        {
          description: "",
          dueAt: nextRehearsal?.starts_at ?? "",
          id: crypto.randomUUID(),
          pieceId: current.pieceIds[0] ?? "",
          targetRehearsalId: nextRehearsal?.id ?? "",
          title: "",
          audienceScope: "all",
          voiceGroupIds: [],
        },
      ],
    }));
  }

  function updateAssignment(
    id: string,
    updates: Partial<RehearsalWrapUpAssignmentDraft>,
  ) {
    setDraft((current) => ({
      ...current,
      assignments: current.assignments.map((assignment) =>
        assignment.id === id ? { ...assignment, ...updates } : assignment,
      ),
    }));
  }

  function removeAssignment(id: string) {
    setDraft((current) => ({
      ...current,
      assignments: current.assignments.filter(
        (assignment) => assignment.id !== id,
      ),
    }));
  }

  function addSection() {
    if (draft.pieceIds.length === 0) {
      setError(t("errors.selectPieceFirst"));
      return;
    }
    setError(null);
    setDraft((current) => ({
      ...current,
      sections: [
        ...current.sections,
        {
          audioEndSeconds: null,
          audioFileId: "",
          audioStartSeconds: null,
          description: "",
          endMeasure: null,
          id: crypto.randomUUID(),
          pieceId: current.pieceIds[0],
          startMeasure: null,
          title: "",
          voiceGroupId: "",
        },
      ],
    }));
  }

  function updateSection(
    id: string,
    updates: Partial<RehearsalWrapUpSectionDraft>,
  ) {
    setDraft((current) => ({
      ...current,
      sections: current.sections.map((section) =>
        section.id === id ? { ...section, ...updates } : section,
      ),
    }));
  }

  function removeSection(id: string) {
    setDraft((current) => ({
      ...current,
      sections: current.sections.filter((section) => section.id !== id),
    }));
  }

  function setPlaybackFromMeasures(section: RehearsalWrapUpSectionDraft) {
    if (
      !section.audioFileId ||
      section.startMeasure === null ||
      section.endMeasure === null
    ) {
      setError(t("errors.playbackNeedsRange"));
      return;
    }
    const map = mapByAudioFileId.get(section.audioFileId);
    const loop = resolveMeasureRangeToLoop({
      endMeasure: section.endMeasure,
      mapEntries: [...(map?.entries ?? [])],
      startMeasure: section.startMeasure,
    });
    if (loop.startSeconds === null || loop.endSeconds === null) {
      setError(t("errors.playbackUnavailable"));
      return;
    }
    setError(null);
    updateSection(section.id, {
      audioEndSeconds: loop.endSeconds,
      audioStartSeconds: loop.startSeconds,
    });
  }

  const removed = original.draft.assignments.filter(task => !draft.assignments.some(row => row.id === task.id));
  const removedSections = original.draft.sections.filter(section => !draft.sections.some(row => row.id === section.id));
  const removalKey = [...removed, ...removedSections].map(row => row.id).join(",");
  const needsConfirmation = Boolean(removalKey && removalKey !== confirmed);

  async function publish() {
    if (needsConfirmation || publishing) return;
    for (const index of [0, 1, 2, 3]) {
      const validationError = validateStep(index, draft);
      if (validationError) {
        setStep(index);
        setError(t(`errors.${validationError}`));
        return;
      }
    }

    setPublishing(true);
    setError(null);
    try {
      const payload: RehearsalWrapUpDraft = {
        ...draft,
        pieceNotes: Object.fromEntries(
          draft.pieceIds.map((id) => [id, draft.pieceNotes[id] ?? ""]),
        ),
        assignments: draft.assignments,
        pieceIds: draft.pieceIds,
        sections: draft.sections,
        summary: draft.summary,
      };
      const result = await saveRehearsalWrapUpAction(
        model.organizationId,
        model.ensemble.id,
        model.rehearsal.id,
        payload,
        original.revision,
        removed.map(task => task.id),
        draft.assignments.filter(task => original.draft.assignments.some(previous =>
          previous.id === task.id && JSON.stringify(previous) === JSON.stringify(task),
        )).map(task => task.id),
      );
      if (!result.ok) {
        setError(t(`errors.${result.error}`));
        return;
      }
      router.push(successHref);
      router.refresh();
    } catch {
      setError(t("errors.publish_failed"));
    } finally {
      setPublishing(false);
    }
  }

  return (
    <div className="space-y-5">
      <header className="space-y-3">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-teal-700">
            {model.rehearsal.archived_at ? t("reopenEyebrow") : t("eyebrow")}
          </p>
          <h1 className="mt-1 text-2xl font-bold text-slate-950 sm:text-3xl">
            {t("title")}
          </h1>
          <p className="mt-2 text-sm leading-6 text-slate-600">
            {t("description")}
          </p>
        </div>
        <ol aria-label={t("progressLabel")} className="grid grid-cols-5 gap-2">
          {steps.map((label, index) => (
            <li key={label}>
              <button
                aria-label={`${index + 1}. ${label}`}
                disabled={publishing}
                aria-current={index === step ? "step" : undefined}
                className={`min-h-12 w-full rounded-lg border px-2 py-2 text-xs font-semibold sm:text-sm ${
                  index === step
                    ? "border-teal-700 bg-teal-50 text-teal-800"
                    : "border-slate-200 bg-white text-slate-600"
                }`}
                onClick={() => {
                  if (index <= step) {
                    setError(null);
                    setStep(index);
                  }
                }}
                type="button"
              >
                <span className="block">{index + 1}</span>
                <span className="hidden sm:block">{label}</span>
              </button>
            </li>
          ))}
        </ol>
      </header>

      <section className="rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-4 shadow-[var(--workspace-shadow)] sm:p-6">
        {step === 0 ? (
          <SummaryStep
            addOtherPiecesLabel={admin("addOtherPieces")}
            addedFromOtherPiecesLabel={admin("addedFromOtherPieces")}
            draft={draft}
            locale={locale}
            model={model}
            onSummaryChange={(summary) =>
              setDraft((current) => ({ ...current, summary }))
            }
            onTogglePiece={togglePiece}
            onPieceNoteChange={(id, note) =>
              setDraft((current) => ({
                ...current,
                pieceNotes: { ...current.pieceNotes, [id]: note },
              }))
            }
            pieceStatusLabel={(status) =>
              statusLabel(status, (key) => pieces(`status.${key}`))
            }
            t={t}
          />
        ) : null}
        {step === 1 ? (
          <AssignmentsStep
            draft={draft}
            locale={locale}
            memberHome={memberHome}
            model={model}
            onAdd={addAssignment}
            onRemove={removeAssignment}
            onUpdate={updateAssignment}
            t={t}
          />
        ) : null}
        {step === 2 ? (
          <PassagesStep
            draft={draft}
            model={model}
            onAdd={addSection}
            onRemove={removeSection}
            onResolvePlayback={setPlaybackFromMeasures}
            onUpdate={updateSection}
            t={t}
          />
        ) : null}
        {step === 4 && model.rehearsal.archived_at ? (
          <p className="mb-3 text-sm">{t("editHelp")}</p>
        ) : null}
        {step === 4 && removalKey ? (
          <fieldset className="mb-4 min-w-0 rounded-xl border border-amber-500 p-4 text-sm">
            <legend className="font-semibold">{t("removals")}</legend>
            <ul className="mb-3 list-disc break-words pl-5">
              {removed.map(task => <li key={task.id}>{t("steps.assignments")} · {task.title}</li>)}
              {removedSections.map(section => <li key={section.id}>{t("steps.passages")} · {section.title}</li>)}
            </ul>
            <label className="flex items-start gap-3 py-2">
              <input type="checkbox" className="mt-1" checked={!needsConfirmation}
                onChange={event => setConfirmed(event.target.checked ? removalKey : "")} />
              {t("confirmRemovals")}
            </label>
          </fieldset>
        ) : null}
        {step === 4 ? (
          <ReviewStep
            draft={draft}
            onEdit={setStep}
            pieceById={pieceById}
            t={t}
            voiceGroupById={voiceGroupById}
          />
        ) : null}
        {step === 0 ? (
          <div className="mt-5 space-y-5">
            <NoteField
              label={t("notes.workedOn")}
              value={draft.workedOnNotes}
              onChange={(workedOnNotes) =>
                setDraft((current) => ({ ...current, workedOnNotes }))
              }
            />
            <PrivateRehearsalNotesField
              value={draft.privateNotes}
              onChange={(privateNotes) =>
                setDraft((current) => ({ ...current, privateNotes }))
              }
            />
          </div>
        ) : null}
        {step === 1 ? (
          <div className="mt-5">
            <NoteField
              label={t("notes.homework")}
              value={draft.homeworkNotes}
              onChange={(homeworkNotes) =>
                setDraft((current) => ({ ...current, homeworkNotes }))
              }
            />
          </div>
        ) : null}
        {step === 2 ? (
          <div className="mt-5">
            <NoteField
              label={t("notes.corrections")}
              value={draft.correctionNotes}
              onChange={(correctionNotes) =>
                setDraft((current) => ({ ...current, correctionNotes }))
              }
            />
          </div>
        ) : null}
        {step === 3 ? (
          <div className="space-y-5">
            <StepHeading
              label={t("steps.attendance")}
              title={t("attendance.question")}
            />
            <p className="text-sm text-slate-600">{t("attendance.hint")}</p>
            {model.attendanceModel.candidates.length === 0 ? (
              <p>{t("attendance.empty")}</p>
            ) : null}
            {model.attendanceModel.candidates.length > 0 ? (
              <div
                aria-label={t("steps.attendance")}
                data-attendance-roster
                role="group"
              >
                <div className="grid grid-cols-[minmax(0,1fr)_6rem] border-b border-[var(--workspace-border)] px-3 py-3 text-sm font-semibold text-[var(--workspace-text)]">
                  <span>{t("attendance.member")}</span>
                  <span className="text-center">{t("attendance.present")}</span>
                </div>
                <div className="mt-4 space-y-4">
                  {attendanceGroups.map((group) => (
                    <fieldset
                      className="space-y-2 border-l-2 border-[var(--workspace-border)] pl-3 sm:pl-4"
                      key={group.id}
                    >
                      <legend className="block text-sm font-bold text-[var(--workspace-text-muted)]">
                        {group.name}
                        {" "}
                        <span className="ml-1 font-medium">
                          ({group.candidates.length})
                        </span>
                      </legend>
                      <div className="divide-y divide-[var(--workspace-border)] overflow-hidden rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)]">
                        {group.candidates.map((candidate) => {
                          const row = draft.attendance.find(
                            (item) => item.userId === candidate.userId,
                          )!;
                          const name =
                            candidate.displayName || t("attendance.unnamed");
                          return (
                            <label
                              className="grid cursor-pointer grid-cols-[minmax(0,1fr)_6rem] items-center"
                              key={candidate.userId}
                              htmlFor={`attendance-${candidate.userId}`}
                            >
                              <span
                                className="min-w-0 break-words px-3 py-2.5 font-semibold text-[var(--workspace-text)]"
                                data-attendance-member
                              >
                                {name}
                                <span className="sr-only">
                                  {t("attendance.present")}
                                </span>
                              </span>
                              <span className="inline-flex min-h-12 w-24 items-center justify-center">
                                <input
                                  id={`attendance-${candidate.userId}`}
                                  type="checkbox"
                                  className="h-5 w-5 accent-teal-700"
                                  checked={row.attended === true}
                                  onChange={(event) => {
                                    const attended = event.target.checked;
                                    setDraft((current) => ({
                                      ...current,
                                      attendance: current.attendance.map((item) =>
                                        item.userId === row.userId
                                          ? { ...item, attended }
                                          : item,
                                      ),
                                    }));
                                  }}
                                />
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </fieldset>
                  ))}
                </div>
              </div>
            ) : null}
            {model.attendanceModel.formerParticipants.length > 0 ? (
              <div className="rounded-lg bg-slate-50 p-4">
                <h3 className="font-semibold">{t("attendance.former")}</h3>
                <ul className="mt-2 space-y-2 text-sm">
                  {model.attendanceModel.formerParticipants.map((person) => (
                    <li key={person.attendanceId}>
                      {person.voiceGroupLabel || t("attendance.unnamed")} ·{" "}
                      {person.attended
                        ? t("attendance.present")
                        : t("attendance.absent")}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        ) : null}
        {step === 4 ? (
          <div className="mt-5 space-y-5">
            <PrivateRehearsalNotes>
              <p className="whitespace-pre-wrap break-words text-sm">
                {draft.privateNotes || t("review.noNote")}
              </p>
              <button
                className={`${secondaryButtonClass} mt-3`}
                onClick={() => setStep(0)}
                type="button"
              >
                {t("actions.edit")}
              </button>
            </PrivateRehearsalNotes>
            {(
              [
                ["workedOnNotes", "notes.workedOn", 0],
                ["homeworkNotes", "notes.homework", 1],
                ["correctionNotes", "notes.corrections", 2],
              ] as const
            ).map(([field, label, index]) => (
              <ReviewBlock
                key={field}
                title={t(label)}
                onEdit={() => setStep(index)}
                t={t}
              >
                <p className="whitespace-pre-wrap text-sm">
                  {draft[field] || t("review.noNote")}
                </p>
              </ReviewBlock>
            ))}
            <ReviewBlock
              title={t("steps.attendance")}
              onEdit={() => setStep(3)}
              t={t}
            >
              <p className="text-sm">
                {t("attendance.total", {
                  present:
                    draft.attendance.filter((row) => row.attended === true)
                      .length +
                    model.attendanceModel.formerParticipants.filter(
                      (row) => row.attended,
                    ).length,
                  absent:
                    draft.attendance.filter((row) => row.attended === false)
                      .length +
                    model.attendanceModel.formerParticipants.filter(
                      (row) => !row.attended,
                    ).length,
                  unrecorded: draft.attendance.filter(
                    (row) => row.attended === null,
                  ).length,
                })}
              </p>
              <ul className="mt-2 space-y-2 text-sm">
                {draft.attendance.map((row) => (
                  <li key={row.userId}>
                    {model.attendanceModel.candidates.find(
                      (candidate) => candidate.userId === row.userId,
                    )?.displayName || t("attendance.unnamed")}{" "}
                    ·{" "}
                    {t(
                      row.attended === null
                        ? "attendance.unrecorded"
                        : row.attended
                          ? "attendance.present"
                          : "attendance.absent",
                    )}
                  </li>
                ))}
              </ul>
            </ReviewBlock>
          </div>
        ) : null}
      </section>

      {error ? (
        <p
          aria-live="polite"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          {error}
        </p>
      ) : null}

      {!model.canPublish ? (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {t("unavailableBeforeEnd")}
        </p>
      ) : null}

      <footer className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
        {step === 0 ? (
          <Link className={secondaryButtonClass} href={adminDetailHref}>
            {t("actions.cancel")}
          </Link>
        ) : (
          <button
            className={secondaryButtonClass}
            onClick={goBack}
            type="button"
          >
            {t("actions.back")}
          </button>
        )}
        {step < steps.length - 1 ? (
          <button className={primaryButtonClass} onClick={goNext} type="button">
            {t("actions.continue")}
          </button>
        ) : (
          <button
            className={primaryButtonClass}
            disabled={publishing || !model.canPublish || needsConfirmation}
            onClick={publish}
            type="button"
          >
            {publishing ? t("actions.publishing") : t("actions.publish")}
          </button>
        )}
      </footer>
    </div>
  );
}

function NoteField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="block">
      <span className="text-sm font-semibold text-slate-900">{label}</span>
      <textarea
        className={textAreaClass}
        maxLength={4000}
        rows={3}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

function SummaryStep({
  addOtherPiecesLabel,
  addedFromOtherPiecesLabel,
  draft,
  locale,
  model,
  onSummaryChange,
  onTogglePiece,
  onPieceNoteChange,
  pieceStatusLabel,
  t,
}: {
  addOtherPiecesLabel: string;
  addedFromOtherPiecesLabel: string;
  draft: MutableWrapUpDraft;
  locale: string;
  model: RehearsalWrapUpModel;
  onSummaryChange: (value: string) => void;
  onTogglePiece: (pieceId: string) => void;
  onPieceNoteChange: (pieceId: string, note: string) => void;
  pieceStatusLabel: (status: string | null) => string;
  t: ReturnType<typeof useTranslations<"rehearsalWrapUp">>;
}) {
  const inProgressPieces = model.pieces.filter(
    (piece) => piece.status === "in_progress",
  );
  const promotedPieces = model.pieces.filter(
    (piece) =>
      piece.status !== "in_progress" && draft.pieceIds.includes(piece.id),
  );
  const otherPieces = model.pieces.filter(
    (piece) =>
      piece.status !== "in_progress" && !draft.pieceIds.includes(piece.id),
  );

  return (
    <div className="space-y-5">
      <div>
        <p className="text-sm font-semibold text-teal-700">
          {t("steps.summary")}
        </p>
        <h2 className="mt-1 text-xl font-bold text-slate-950">
          {t("summary.question")}
        </h2>
      </div>
      <dl className="grid gap-3 rounded-lg bg-slate-50 p-4 text-sm sm:grid-cols-3">
        <Meta
          label={t("summary.date")}
          value={formatDate(model.rehearsal.starts_at, locale)}
        />
        <Meta label={t("summary.ensemble")} value={model.ensemble.name} />
        <Meta
          label={t("summary.attendance")}
          value={t("attendance.total", {
            present:
              draft.attendance.filter((row) => row.attended === true).length +
              model.attendanceModel.formerParticipants.filter(
                (row) => row.attended,
              ).length,
            absent:
              draft.attendance.filter((row) => row.attended === false).length +
              model.attendanceModel.formerParticipants.filter(
                (row) => !row.attended,
              ).length,
            unrecorded: draft.attendance.filter((row) => row.attended === null)
              .length,
          })}
        />
      </dl>
      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold text-slate-900">
          {t("summary.pieces")}
        </legend>
        {inProgressPieces.map((piece) => (
          <WrapUpPieceOption
            checked={draft.pieceIds.includes(piece.id)}
            key={piece.id}
            note={draft.pieceNotes[piece.id] ?? ""}
            onNoteChange={(note) => onPieceNoteChange(piece.id, note)}
            onToggle={() => onTogglePiece(piece.id)}
            piece={piece}
            pieceNoteLabel={t("notes.piece", { piece: piece.title })}
            statusLabel={pieceStatusLabel(piece.status)}
          />
        ))}
        {inProgressPieces.length > 0 && promotedPieces.length > 0 ? (
          <div className="flex items-center gap-3 pt-1" role="separator">
            <span className="h-px flex-1 bg-slate-200" />
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-400">
              {addedFromOtherPiecesLabel}
            </span>
            <span className="h-px flex-1 bg-slate-200" />
          </div>
        ) : null}
        {promotedPieces.map((piece) => (
          <WrapUpPieceOption
            checked
            key={piece.id}
            note={draft.pieceNotes[piece.id] ?? ""}
            onNoteChange={(note) => onPieceNoteChange(piece.id, note)}
            onToggle={() => onTogglePiece(piece.id)}
            piece={piece}
            pieceNoteLabel={t("notes.piece", { piece: piece.title })}
            showStatus
            statusLabel={pieceStatusLabel(piece.status)}
          />
        ))}
        {otherPieces.length > 0 ? (
          <details className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-3">
            <summary className="cursor-pointer text-sm font-semibold text-slate-800">
              {addOtherPiecesLabel} ({otherPieces.length})
            </summary>
            <div className="mt-3 space-y-2">
              {otherPieces.map((piece) => (
                <WrapUpPieceOption
                  checked={false}
                  key={piece.id}
                  note={draft.pieceNotes[piece.id] ?? ""}
                  onNoteChange={(note) => onPieceNoteChange(piece.id, note)}
                  onToggle={() => onTogglePiece(piece.id)}
                  piece={piece}
                  pieceNoteLabel={t("notes.piece", { piece: piece.title })}
                  showStatus
                  statusLabel={pieceStatusLabel(piece.status)}
                />
              ))}
            </div>
          </details>
        ) : null}
      </fieldset>
      <label className="block">
        <span className="text-sm font-semibold text-slate-900">
          {t("summary.note")}
        </span>
        <textarea
          className={textAreaClass}
          maxLength={4000}
          onChange={(event) => onSummaryChange(event.target.value)}
          placeholder={t("summary.notePlaceholder")}
          rows={4}
          value={draft.summary}
        />
      </label>
    </div>
  );
}

function WrapUpPieceOption({
  checked,
  note,
  onNoteChange,
  onToggle,
  piece,
  pieceNoteLabel,
  showStatus = false,
  statusLabel: pieceStatus,
}: {
  checked: boolean;
  note: string;
  onNoteChange: (note: string) => void;
  onToggle: () => void;
  piece: RehearsalWrapUpModel["pieces"][number];
  pieceNoteLabel: string;
  showStatus?: boolean;
  statusLabel: string;
}) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
      <label className="flex min-h-12 items-center gap-3">
        <input
          checked={checked}
          className="h-5 w-5 shrink-0 accent-teal-700"
          onChange={onToggle}
          type="checkbox"
        />
        <span>
          <span className="block font-semibold text-slate-950">
            {piece.title}
            {showStatus ? (
              <span className="ml-2 text-xs font-normal text-slate-500">
                {pieceStatus}
              </span>
            ) : null}
          </span>
          {piece.composer ? (
            <span className="block text-xs text-slate-500">
              {piece.composer}
            </span>
          ) : null}
        </span>
      </label>
      {checked ? (
        <div className="mt-3 pb-1">
          <NoteField
            label={pieceNoteLabel}
            value={note}
            onChange={onNoteChange}
          />
        </div>
      ) : null}
    </div>
  );
}

function AssignmentsStep({
  draft,
  locale,
  memberHome,
  model,
  onAdd,
  onRemove,
  onUpdate,
  t,
}: {
  draft: MutableWrapUpDraft;
  locale: string;
  memberHome: ReturnType<typeof useTranslations<"memberHome">>;
  model: RehearsalWrapUpModel;
  onAdd: () => void;
  onRemove: (id: string) => void;
  onUpdate: (
    id: string,
    updates: Partial<RehearsalWrapUpAssignmentDraft>,
  ) => void;
  t: ReturnType<typeof useTranslations<"rehearsalWrapUp">>;
}) {
  return (
    <div className="space-y-5">
      <StepHeading
        label={t("steps.assignments")}
        title={t("assignments.question")}
      />
      {draft.assignments.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 px-4 py-5 text-sm text-slate-600">
          {t("assignments.empty")}
        </p>
      ) : null}
      {draft.assignments.map((assignment, index) => (
        <div
          className="space-y-4 rounded-xl border border-slate-200 p-4"
          key={assignment.id}
        >
          <div className="flex items-center justify-between gap-3">
            <h3 className="font-semibold text-slate-950">
              {t("assignments.item", { number: index + 1 })}
            </h3>
            <button
              className="min-h-11 rounded-md px-3 text-sm font-semibold text-red-700"
              onClick={() => onRemove(assignment.id)}
              type="button"
            >
              {t("actions.remove")}
            </button>
          </div>
          <label className="block">
            <span className="text-sm font-semibold text-slate-900">
              {t("fields.instruction")}
            </span>
            <input
              className={inputClass}
              maxLength={2000}
              onChange={(event) =>
                onUpdate(assignment.id, { title: event.target.value })
              }
              placeholder={t("assignments.instructionPlaceholder")}
              value={assignment.title}
            />
          </label>
          <label className="block">
            <span className="text-sm font-semibold text-slate-900">
              {t("fields.details")}
            </span>
            <textarea
              className={textAreaClass}
              maxLength={2000}
              onChange={(event) =>
                onUpdate(assignment.id, { description: event.target.value })
              }
              rows={3}
              value={assignment.description}
            />
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <PieceSelect
              allowEmpty
              pieceIds={draft.pieceIds}
              pieces={model.pieces}
              t={t}
              value={assignment.pieceId}
              onChange={(pieceId) => onUpdate(assignment.id, { pieceId, taskRange: { ...emptyTaskRange } })}
            />
            <AssignmentAudienceFields
              onChange={(audience) => onUpdate(assignment.id, audience)}
              t={t}
              assignment={assignment}
              voiceGroups={model.voiceGroups}
            />
          </div>
          <label className="block">
            <span className="text-sm font-semibold text-slate-900">
              {t("fields.dueDate")}
            </span>
            <input
              className={inputClass}
              onChange={(event) =>
                onUpdate(assignment.id, {
                  dueAt: localDateTimeToIso(event.target.value),
                })
              }
              type="datetime-local"
              value={isoToLocalDateTime(assignment.dueAt)}
            />
          </label>
          {model.nextRehearsal ? (
            <label className="flex min-h-12 items-start gap-3 rounded-lg bg-slate-50 p-3 text-sm">
              <input
                checked={
                  assignment.targetRehearsalId === model.nextRehearsal.id
                }
                className="mt-0.5 h-5 w-5 shrink-0 accent-teal-700"
                onChange={(event) =>
                  onUpdate(assignment.id, {
                    targetRehearsalId: event.target.checked
                      ? model.nextRehearsal!.id
                      : "",
                  })
                }
                type="checkbox"
              />
              <span>
                <span className="block font-semibold text-slate-900">
                  {t("assignments.linkNext")}
                </span>
                <span className="block text-slate-600">
                  {memberHome(`rehearsalTypes.${model.nextRehearsal.type}`)} ·{" "}
                  {formatDate(model.nextRehearsal.starts_at, locale)}
                </span>
              </span>
            </label>
          ) : null}
          <PracticeTaskRangeFields value={assignment.taskRange ?? { ...emptyTaskRange }}
            onChange={taskRange => onUpdate(assignment.id, { taskRange })}
            pieceId={assignment.pieceId} options={model.playbackOptions} />
        </div>
      ))}
      <button className={secondaryButtonClass} onClick={onAdd} type="button">
        {t("assignments.add")}
      </button>
    </div>
  );
}

function PassagesStep({
  draft,
  model,
  onAdd,
  onRemove,
  onResolvePlayback,
  onUpdate,
  t,
}: {
  draft: MutableWrapUpDraft;
  model: RehearsalWrapUpModel;
  onAdd: () => void;
  onRemove: (id: string) => void;
  onResolvePlayback: (section: RehearsalWrapUpSectionDraft) => void;
  onUpdate: (id: string, updates: Partial<RehearsalWrapUpSectionDraft>) => void;
  t: ReturnType<typeof useTranslations<"rehearsalWrapUp">>;
}) {
  return (
    <div className="space-y-5">
      <StepHeading label={t("steps.passages")} title={t("passages.question")} />
      {draft.sections.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 px-4 py-5 text-sm text-slate-600">
          {t("passages.empty")}
        </p>
      ) : null}
      {draft.sections.map((section, index) => {
        const audioFiles = model.audioFiles.filter(
          (file) => file.pieceId === section.pieceId,
        );
        const hasResolvedPlayback =
          section.audioStartSeconds !== null &&
          section.audioEndSeconds !== null;
        return (
          <div
            className="space-y-4 rounded-xl border border-slate-200 p-4"
            key={section.id}
          >
            <div className="flex items-center justify-between gap-3">
              <h3 className="font-semibold text-slate-950">
                {t("passages.item", { number: index + 1 })}
              </h3>
              <button
                className="min-h-11 rounded-md px-3 text-sm font-semibold text-red-700"
                onClick={() => onRemove(section.id)}
                type="button"
              >
                {t("actions.remove")}
              </button>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <PieceSelect
                pieceIds={draft.pieceIds}
                pieces={model.pieces}
                t={t}
                value={section.pieceId}
                onChange={(pieceId) =>
                  onUpdate(section.id, {
                    audioEndSeconds: null,
                    audioFileId: "",
                    audioStartSeconds: null,
                    pieceId,
                  })
                }
              />
              <AudienceSelect
                onChange={(voiceGroupId) =>
                  onUpdate(section.id, { voiceGroupId })
                }
                t={t}
                value={section.voiceGroupId}
                voiceGroups={model.voiceGroups}
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <MeasureInput
                label={t("fields.startMeasure")}
                onChange={(startMeasure) =>
                  onUpdate(section.id, {
                    audioEndSeconds: null,
                    audioStartSeconds: null,
                    startMeasure,
                  })
                }
                value={section.startMeasure}
              />
              <MeasureInput
                label={t("fields.endMeasure")}
                onChange={(endMeasure) =>
                  onUpdate(section.id, {
                    audioEndSeconds: null,
                    audioStartSeconds: null,
                    endMeasure,
                  })
                }
                value={section.endMeasure}
              />
            </div>
            <label className="block">
              <span className="text-sm font-semibold text-slate-900">
                {t("fields.label")}
              </span>
              <input
                className={inputClass}
                maxLength={2000}
                onChange={(event) =>
                  onUpdate(section.id, { title: event.target.value })
                }
                placeholder={t("passages.labelPlaceholder")}
                value={section.title}
              />
            </label>
            <label className="block">
              <span className="text-sm font-semibold text-slate-900">
                {t("fields.note")}
              </span>
              <textarea
                className={textAreaClass}
                maxLength={2000}
                onChange={(event) =>
                  onUpdate(section.id, { description: event.target.value })
                }
                rows={3}
                value={section.description}
              />
            </label>
            {audioFiles.length > 0 ? (
              <div className="space-y-3 rounded-lg bg-slate-50 p-3">
                <label className="block">
                  <span className="text-sm font-semibold text-slate-900">
                    {t("fields.playback")}
                  </span>
                  <select
                    className={inputClass}
                    onChange={(event) =>
                      onUpdate(section.id, {
                        audioEndSeconds: null,
                        audioFileId: event.target.value,
                        audioStartSeconds: null,
                      })
                    }
                    value={section.audioFileId}
                  >
                    <option value="">{t("passages.noPlayback")}</option>
                    {audioFiles.map((file) => (
                      <option key={file.id} value={file.id}>
                        {file.title}
                      </option>
                    ))}
                  </select>
                </label>
                {section.audioFileId &&
                mapByAudio(model).has(section.audioFileId) ? (
                  <button
                    className={secondaryButtonClass}
                    onClick={() => onResolvePlayback(section)}
                    type="button"
                  >
                    {hasResolvedPlayback
                      ? t("passages.playbackResolved")
                      : t("passages.resolvePlayback")}
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
        );
      })}
      <button className={secondaryButtonClass} onClick={onAdd} type="button">
        {t("passages.add")}
      </button>
    </div>
  );
}

function ReviewStep({
  draft,
  onEdit,
  pieceById,
  t,
  voiceGroupById,
}: {
  draft: MutableWrapUpDraft;
  onEdit: (step: number) => void;
  pieceById: Map<string, RehearsalWrapUpModel["pieces"][number]>;
  t: ReturnType<typeof useTranslations<"rehearsalWrapUp">>;
  voiceGroupById: Map<string, RehearsalWrapUpModel["voiceGroups"][number]>;
}) {
  return (
    <div className="space-y-5">
      <StepHeading label={t("steps.review")} title={t("review.question")} />
      <ReviewBlock onEdit={() => onEdit(0)} title={t("review.notes")} t={t}>
        <p className="text-sm leading-6 text-slate-700">
          {draft.summary || t("review.noNote")}
        </p>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-700">
          {draft.pieceIds.map((id) => (
            <li key={id}>
              {pieceById.get(id)?.title}
              {draft.pieceNotes[id] ? (
                <p className="whitespace-pre-wrap">{draft.pieceNotes[id]}</p>
              ) : null}
            </li>
          ))}
        </ul>
      </ReviewBlock>
      <ReviewBlock
        onEdit={() => onEdit(1)}
        title={t("review.assignments")}
        t={t}
      >
        {draft.assignments.length > 0 ? (
          <ul className="space-y-2 text-sm text-slate-700">
            {draft.assignments.map((assignment) => (
              <li key={assignment.id}>
                <span className="font-semibold text-slate-950">
                  {assignment.audienceScope === "all"
                    ? t("fields.everyone")
                    : assignment.voiceGroupIds.map((id) =>
                        voiceGroupById.get(id)?.name ?? id,
                      ).join(", ")}:
                </span>{" "}
                {assignment.title}
                {assignment.pieceId
                  ? ` · ${pieceById.get(assignment.pieceId)?.title}`
                  : ""}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-slate-600">{t("review.none")}</p>
        )}
      </ReviewBlock>
      <ReviewBlock onEdit={() => onEdit(2)} title={t("review.passages")} t={t}>
        {draft.sections.length > 0 ? (
          <ul className="space-y-2 text-sm text-slate-700">
            {draft.sections.map((section) => (
              <li key={section.id}>
                <span className="font-semibold text-slate-950">
                  {pieceById.get(section.pieceId)?.title}
                </span>{" "}
                · {audienceName(section.voiceGroupId, voiceGroupById, t)} ·{" "}
                {t("review.measureRange", {
                  start: section.startMeasure ?? "?",
                  end: section.endMeasure ?? "?",
                })}{" "}
                · {section.title}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-slate-600">{t("review.none")}</p>
        )}
      </ReviewBlock>
    </div>
  );
}

function ReviewBlock({
  children,
  onEdit,
  t,
  title,
}: {
  children: React.ReactNode;
  onEdit: () => void;
  t: ReturnType<typeof useTranslations<"rehearsalWrapUp">>;
  title: string;
}) {
  return (
    <section className="rounded-lg border border-slate-200 p-4">
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-semibold text-slate-950">{title}</h3>
        <button
          className="min-h-11 px-3 text-sm font-semibold text-teal-700"
          onClick={onEdit}
          type="button"
        >
          {t("actions.edit")}
        </button>
      </div>
      <div className="mt-2">{children}</div>
    </section>
  );
}

function StepHeading({ label, title }: { label: string; title: string }) {
  return (
    <div>
      <p className="text-sm font-semibold text-teal-700">{label}</p>
      <h2 className="mt-1 text-xl font-bold text-slate-950">{title}</h2>
    </div>
  );
}

function PieceSelect({
  allowEmpty = false,
  onChange,
  pieceIds,
  pieces,
  t,
  value,
}: {
  allowEmpty?: boolean;
  onChange: (value: string) => void;
  pieceIds: readonly string[];
  pieces: RehearsalWrapUpModel["pieces"];
  t: ReturnType<typeof useTranslations<"rehearsalWrapUp">>;
  value: string;
}) {
  return (
    <label className="block">
      <span className="text-sm font-semibold text-slate-900">
        {t("fields.piece")}
      </span>
      <select
        className={inputClass}
        onChange={(event) => onChange(event.target.value)}
        value={value}
      >
        {allowEmpty ? (
          <option value="">{t("fields.noSpecificPiece")}</option>
        ) : null}
        {!value && !allowEmpty ? (
          <option value="">{t("fields.choosePiece")}</option>
        ) : null}
        {pieces
          .filter((piece) => pieceIds.includes(piece.id))
          .map((piece) => (
            <option key={piece.id} value={piece.id}>
              {piece.title}
            </option>
          ))}
      </select>
    </label>
  );
}

function AssignmentAudienceFields({
  assignment,
  onChange,
  t,
  voiceGroups,
}: {
  assignment: RehearsalWrapUpAssignmentDraft;
  onChange: (audience: Pick<RehearsalWrapUpAssignmentDraft, "audienceScope" | "voiceGroupIds">) => void;
  t: ReturnType<typeof useTranslations<"rehearsalWrapUp">>;
  voiceGroups: RehearsalWrapUpModel["voiceGroups"];
}) {
  const audience = useTranslations("voiceGroups.audience");
  return (
    <fieldset className="space-y-3 rounded-lg border border-slate-200 p-3">
      <legend className="px-1 text-sm font-semibold text-slate-900">
        {t("fields.target")}
      </legend>
      <p className="text-sm text-slate-600">{t("fields.targetHint")}</p>
      <div className="grid gap-2 sm:grid-cols-2">
        {(["all", "selected"] as const).map((scope) => (
          <label className="flex min-h-11 items-center gap-3 text-sm font-semibold" key={scope}>
            <input
              checked={assignment.audienceScope === scope}
              name={`assignment-audience-${assignment.id}`}
              onChange={() => onChange({ audienceScope: scope, voiceGroupIds: [] })}
              type="radio"
              value={scope}
            />
            {audience(scope)}
          </label>
        ))}
      </div>
      {assignment.audienceScope === "selected" ? (
        <div className="grid gap-2 sm:grid-cols-2">
          {voiceGroups.map((group) => (
            <label className="flex min-h-11 items-center gap-3 text-sm" key={group.id}>
              <input
                checked={assignment.voiceGroupIds.includes(group.id)}
                onChange={(event) => onChange({
                  audienceScope: "selected",
                  voiceGroupIds: event.target.checked
                    ? [...assignment.voiceGroupIds, group.id]
                    : assignment.voiceGroupIds.filter((id) => id !== group.id),
                })}
                type="checkbox"
              />
              {group.name}
            </label>
          ))}
        </div>
      ) : null}
    </fieldset>
  );
}

function AudienceSelect({
  onChange,
  t,
  value,
  voiceGroups,
}: {
  onChange: (value: string) => void;
  t: ReturnType<typeof useTranslations<"rehearsalWrapUp">>;
  value: string;
  voiceGroups: RehearsalWrapUpModel["voiceGroups"];
}) {
  return (
    <label className="block">
      <span className="text-sm font-semibold text-slate-900">
        {t("fields.target")}
      </span>
      <select
        className={inputClass}
        onChange={(event) => onChange(event.target.value)}
        value={value}
      >
        <option value="">{t("fields.everyone")}</option>
        {voiceGroups.map((group) => (
          <option key={group.id} value={group.id}>
            {group.name}
          </option>
        ))}
      </select>
    </label>
  );
}

function MeasureInput({
  label,
  onChange,
  value,
}: {
  label: string;
  onChange: (value: number | null) => void;
  value: number | null;
}) {
  return (
    <label className="block">
      <span className="text-sm font-semibold text-slate-900">{label}</span>
      <input
        className={inputClass}
        min={0.5}
        onChange={(event) => onChange(numberOrNull(event.target.value))}
        step={0.5}
        type="number"
        value={value ?? ""}
      />
    </label>
  );
}

function Meta({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="font-semibold text-slate-500">{label}</dt>
      <dd className="mt-1 text-slate-900">{value}</dd>
    </div>
  );
}

function validateStep(step: number, draft: MutableWrapUpDraft) {
  if (
    step === 3 &&
    draft.attendance.some((row) => row.attended === null && row.note.trim())
  )
    return "attendance_invalid";
  if (step === 0 && !draft.summary.trim() && draft.pieceIds.length === 0) {
    return "summary_invalid";
  }
  if (
    step === 1 &&
    draft.assignments.some(
      (assignment) =>
        !assignment.title.trim() ||
        (assignment.audienceScope === "selected" && assignment.voiceGroupIds.length === 0) ||
        (assignment.pieceId !== "" &&
          !draft.pieceIds.includes(assignment.pieceId)),
    )
  ) {
    return "assignment_invalid";
  }
  if (
    step === 2 &&
    draft.sections.some(
      (section) =>
        !section.title.trim() ||
        !draft.pieceIds.includes(section.pieceId) ||
        section.startMeasure === null ||
        section.endMeasure === null ||
        section.startMeasure <= 0 ||
        section.endMeasure < section.startMeasure ||
        !Number.isInteger(section.startMeasure * 2) ||
        !Number.isInteger(section.endMeasure * 2),
    )
  ) {
    return "passage_invalid";
  }
  return null;
}

function audienceName(
  voiceGroupId: string,
  voiceGroups: Map<string, RehearsalWrapUpModel["voiceGroups"][number]>,
  t: ReturnType<typeof useTranslations<"rehearsalWrapUp">>,
) {
  return voiceGroupId
    ? (voiceGroups.get(voiceGroupId)?.name ?? t("fields.everyone"))
    : t("fields.everyone");
}

function formatDate(value: string, locale: string) {
  return new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function isoToLocalDateTime(value: string) {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

function localDateTimeToIso(value: string) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : "";
}

function numberOrNull(value: string) {
  const parsed = Number(value);
  return value.trim() && Number.isFinite(parsed) ? parsed : null;
}

function mapByAudio(model: RehearsalWrapUpModel) {
  return new Set(model.measureMaps.map((map) => map.audioFileId));
}

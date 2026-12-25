"use client";

import { T } from "@/components/T";
import { useTranslations } from "next-intl";
import {
  deleteScopedCalendarEventAction,
  deleteScopedProjectAction,
  deleteScopedRecordingAction,
  saveScopedCalendarEventAction,
  saveScopedProjectAction,
} from "@/lib/actions/scoped-admin-mutations";
import { useScopedAdminAction } from "@/components/admin/ScopedAdminMutationProvider";
import {
  AdminInlineFeedback,
  useAdminActionFeedback,
} from "@/components/AdminFeedback";
import { ConfirmSubmitButton } from "@/components/ConfirmSubmitButton";
import {
  calendarEventFormType,
  calendarEventFormTypeOptions,
  stripCalendarBreakMarker,
} from "@/lib/calendar";
import { formatDateTimeInput } from "@/lib/format";
import type { CalendarEvent, Ensemble, Piece, Project, Recording } from "@/types/database";
import { ConcertProgramEditor } from "@/components/concerts/ConcertProgramEditor";
import type { ConcertProgramItemDraft } from "@/lib/concerts/program";

const inputClass =
  "mt-2 min-h-12 w-full rounded-lg border border-[var(--workspace-border-strong)] bg-[var(--workspace-surface)] px-4 text-base outline-none focus:border-[var(--workspace-focus)]";
const textAreaClass =
  "mt-2 w-full rounded-lg border border-[var(--workspace-border-strong)] bg-[var(--workspace-surface)] px-4 py-3 text-base outline-none focus:border-[var(--workspace-focus)]";

export function ProjectForm({
  ensembles,
  pieces,
  project,
  program = [],
  selectedEnsembleIds = [],
}: {
  ensembles: Ensemble[];
  pieces: Piece[];
  project?: Project;
  program?: readonly ConcertProgramItemDraft[];
  selectedEnsembleIds?: string[];
}) {
  const { feedback, saving, runWithFeedback } = useAdminActionFeedback();
  const saveProjectMutation = useScopedAdminAction(
    saveScopedProjectAction,
  );
  async function saveProject(formData: FormData) {
    if (!project) {
      await saveProjectMutation(formData);
      return;
    }

    await runWithFeedback(saveProjectMutation, formData, "Concert saved.");
  }

  return (
    <form
      action={saveProject}
      className="space-y-4"
      onReset={(event) => event.preventDefault()}
    >
      {project ? <input type="hidden" name="id" value={project.id} /> : null}
      <label className="block">
        <span className="text-sm font-semibold text-slate-800"><T id="common.title" /></span>
        <input className={inputClass} name="title" defaultValue={project?.title} required />
      </label>
      <label className="block">
        <span className="text-sm font-semibold text-slate-800"><T id="common.slug" /></span>
        <input className={inputClass} name="slug" defaultValue={project?.slug} />
      </label>
      <label className="block">
        <span className="text-sm font-semibold text-slate-800"><T id="common.notes" /></span>
        <textarea
          className={textAreaClass}
          name="description"
          rows={5}
          defaultValue={project?.description ?? ""}
        />
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="text-sm font-semibold text-slate-800"><T id="admin.dateTime" /></span>
          <input
            className={inputClass}
            name="starts_at"
            type="datetime-local"
            defaultValue={project?.starts_at ? formatDateTimeInput(project.starts_at) : ""}
            required
          />
        </label>
        <label className="block">
          <span className="text-sm font-semibold text-slate-800"><T id="common.location" /></span>
          <input className={inputClass} name="location" defaultValue={project?.location ?? ""} />
        </label>
      </div>
      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold text-slate-800">
          <T id="admin.ensembleAssignments" />
        </legend>
        {ensembles.map((ensemble) => (
          <label
            className="flex min-h-11 items-center gap-3 rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-800"
            key={ensemble.id}
          >
            <input
              className="h-5 w-5 accent-teal-700"
              defaultChecked={selectedEnsembleIds.includes(ensemble.id)}
              name="ensemble_ids"
              type="checkbox"
              value={ensemble.id}
            />
            <span>{ensemble.name}</span>
          </label>
        ))}
        {ensembles.length === 0 ? (
          <p className="text-sm text-slate-500"><T id="admin.noActiveEnsembles" /></p>
        ) : null}
        <p className="text-xs text-slate-500"><T id="admin.projectEnsembleAssignmentsHelp" /></p>
      </fieldset>
      <ConcertProgramEditor initialItems={program} pieces={pieces} />
      <label className="flex min-h-12 items-center gap-3 text-sm font-semibold text-slate-800">
        <input
          className="h-5 w-5 accent-teal-700"
          name="is_published"
          type="checkbox"
          defaultChecked={project?.is_published ?? false}
        />
        <T id="admin.publishedForMembers" />
      </label>
      {feedback ? <AdminInlineFeedback feedback={feedback} /> : null}
      <button
        className="min-h-12 rounded-lg bg-teal-700 px-5 py-3 font-semibold text-white disabled:opacity-60"
        disabled={saving}
      >
        {saving ? <T id="buttons.saving" /> : <T id="admin.saveConcert" />}
      </button>
    </form>
  );
}

export function DeleteProjectForm({
  className = "rounded-lg border border-red-200 px-4 py-2 text-sm font-semibold text-red-700",
  project,
}: {
  className?: string;
  project: Project;
}) {
  const t = useTranslations("admin.confirm");
  const action = useScopedAdminAction(deleteScopedProjectAction);

  return (
    <form action={action}>
      <input type="hidden" name="id" value={project.id} />
      <ConfirmSubmitButton
        className={className}
        message={t("deleteConcert", { title: project.title })}
      >
        <T id="admin.deleteConcert" />
      </ConfirmSubmitButton>
    </form>
  );
}

export function DeleteRecordingForm({ recording }: { recording: Recording }) {
  const t = useTranslations("admin.confirm");
  const action = useScopedAdminAction(
    deleteScopedRecordingAction,
  );

  return (
    <form action={action}>
      <input type="hidden" name="id" value={recording.id} />
      <ConfirmSubmitButton
        className="rounded-lg border border-red-200 px-4 py-2 text-sm font-semibold text-red-700"
        message={
          recording.storage_path
            ? t("deleteRecordingWithFile", { title: recording.title })
            : t("deleteRecording", { title: recording.title })
        }
      >
        <T id="admin.deleteRecording" />
      </ConfirmSubmitButton>
    </form>
  );
}

export function CalendarEventForm({ event }: { event?: CalendarEvent }) {
  const { feedback, saving, runWithFeedback } = useAdminActionFeedback();
  const saveCalendarEventMutation = useScopedAdminAction(
    saveScopedCalendarEventAction,
  );

  async function saveCalendarEvent(formData: FormData) {
    if (!event) {
      await saveCalendarEventMutation(formData);
      return;
    }

    await runWithFeedback(saveCalendarEventMutation, formData, "Calendar event saved.");
  }

  return (
    <form action={saveCalendarEvent} className="space-y-4">
      {event ? <input type="hidden" name="id" value={event.id} /> : null}
      <label className="block">
        <span className="text-sm font-semibold text-slate-800"><T id="common.title" /></span>
        <input className={inputClass} name="title" defaultValue={event?.title} required />
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="text-sm font-semibold text-slate-800"><T id="common.type" /></span>
          <select
            className={inputClass}
            name="event_type"
            defaultValue={calendarEventFormType(event)}
          >
            {calendarEventFormTypeOptions.map((option) => (
              <option key={option.value} value={option.value}>
                <T id={`calendar.eventTypes.${option.value}`} />
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="text-sm font-semibold text-slate-800"><T id="common.visibility" /></span>
          <select
            className={inputClass}
            name="visibility"
            defaultValue={event?.visibility ?? "members"}
          >
            <option value="members"><T id="common.members" /></option>
            <option value="admins"><T id="common.admins" /></option>
          </select>
        </label>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="text-sm font-semibold text-slate-800"><T id="common.start" /></span>
          <input
            className={inputClass}
            name="starts_at"
            type="datetime-local"
            defaultValue={event?.starts_at ? formatDateTimeInput(event.starts_at) : ""}
            required
          />
        </label>
        <label className="block">
          <span className="text-sm font-semibold text-slate-800"><T id="common.end" /></span>
          <input
            className={inputClass}
            name="ends_at"
            type="datetime-local"
            defaultValue={event?.ends_at ? formatDateTimeInput(event.ends_at) : ""}
          />
        </label>
      </div>
      <label className="block">
        <span className="text-sm font-semibold text-slate-800"><T id="common.location" /></span>
        <input className={inputClass} name="location" defaultValue={event?.location ?? ""} />
      </label>
      <label className="block">
        <span className="text-sm font-semibold text-slate-800"><T id="common.description" /></span>
        <textarea
          className={textAreaClass}
          name="description"
          rows={5}
          defaultValue={stripCalendarBreakMarker(event?.description)}
        />
      </label>
      <label className="flex min-h-12 items-center gap-3 text-sm font-semibold text-slate-800">
        <input
          className="h-5 w-5 accent-teal-700"
          name="is_cancelled"
          type="checkbox"
          defaultChecked={event?.is_cancelled ?? false}
        />
        <T id="admin.cancelled" />
      </label>
      {feedback ? <AdminInlineFeedback feedback={feedback} /> : null}
      <button
        className="min-h-12 rounded-lg bg-teal-700 px-5 py-3 font-semibold text-white disabled:opacity-60"
        disabled={saving}
      >
        {saving ? <T id="buttons.saving" /> : <T id="admin.saveCalendarEvent" />}
      </button>
    </form>
  );
}

export function DeleteCalendarEventForm({
  className = "rounded-lg border border-red-200 px-4 py-2 text-sm font-semibold text-red-700",
  event,
}: {
  className?: string;
  event: CalendarEvent;
}) {
  const t = useTranslations("admin.confirm");
  const action = useScopedAdminAction(
    deleteScopedCalendarEventAction,
  );

  return (
    <form action={action}>
      <input type="hidden" name="id" value={event.id} />
      <ConfirmSubmitButton
        className={className}
        message={t("deleteCalendarEvent", { title: event.title })}
      >
        <T id="admin.deleteCalendarEvent" />
      </ConfirmSubmitButton>
    </form>
  );
}

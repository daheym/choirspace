"use client";

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import {
  type BatchCalendarPreview,
} from "@/lib/actions/calendar-batch";
import { weekdayOptions } from "@/lib/calendar-batch";
import { calendarEventTypeOptions } from "@/lib/calendar";
import { REHEARSAL_TYPES } from "@/lib/rehearsals";
import { AdminInlineFeedback } from "@/components/AdminFeedback";
import { PendingSubmitButton } from "@/components/PendingSubmitButton";
import { VoiceGroupAudienceFields } from "@/components/VoiceGroupAudienceFields";
import type { RehearsalType, VoiceGroup } from "@/types/database";
import {
  createScopedBatchCalendarEventsAction,
  createScopedRehearsalBatchAction,
  previewScopedBatchCalendarEventsAction,
  previewScopedRehearsalBatchAction,
} from "@/lib/actions/scoped-admin-mutations";
import {
  useScopedAdminAction,
  useScopedEnsembleAdminAction,
} from "@/components/admin/ScopedAdminMutationProvider";

const inputClass =
  "mt-2 min-h-12 w-full rounded-lg border border-[var(--workspace-border-strong)] bg-[var(--workspace-surface)] px-4 text-base outline-none focus:border-[var(--workspace-focus)]";
const textAreaClass =
  "mt-2 w-full rounded-lg border border-[var(--workspace-border-strong)] bg-[var(--workspace-surface)] px-4 py-3 text-base outline-none focus:border-[var(--workspace-focus)]";

export function BatchCalendarEventForm({ voiceGroups }: { voiceGroups: VoiceGroup[] }) {
  const createBatchMutation = useScopedAdminAction(
    createScopedBatchCalendarEventsAction,
  );
  const previewBatchMutation = useScopedAdminAction(
    previewScopedBatchCalendarEventsAction,
  );
  return (
    <BatchCalendarEventFields
      createBatchMutation={createBatchMutation}
      eventKind="calendar_event"
      previewBatchMutation={previewBatchMutation}
      voiceGroups={voiceGroups}
    />
  );
}

export function RehearsalBatchForm({ voiceGroups }: { voiceGroups: VoiceGroup[] }) {
  const createBatchMutation = useScopedEnsembleAdminAction(
    createScopedRehearsalBatchAction,
  );
  const previewBatchMutation = useScopedEnsembleAdminAction(
    previewScopedRehearsalBatchAction,
  );
  return (
    <BatchCalendarEventFields
      createBatchMutation={createBatchMutation}
      eventKind="rehearsal"
      previewBatchMutation={previewBatchMutation}
      voiceGroups={voiceGroups}
    />
  );
}

function BatchCalendarEventFields({
  createBatchMutation,
  eventKind,
  previewBatchMutation,
  voiceGroups,
}: {
  createBatchMutation: (formData: FormData) => Promise<void>;
  eventKind: "calendar_event" | "rehearsal";
  previewBatchMutation: (formData: FormData) => Promise<BatchCalendarPreview>;
  voiceGroups: VoiceGroup[];
}) {
  const t = useTranslations("admin.batchCalendar");
  const common = useTranslations("common");
  const calendar = useTranslations("calendar");
  const rehearsals = useTranslations("rehearsals");
  const formRef = useRef<HTMLFormElement>(null);
  const [preview, setPreview] = useState<BatchCalendarPreview | null>(null);
  const [message, setMessage] = useState<{ message: string; tone: "success" | "error" | "info" } | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [rehearsalType, setRehearsalType] = useState<RehearsalType>("regular");
  const [limitMode, setLimitMode] = useState("end_date");
  const clearPreview = () => {
    setPreview(null);
    setMessage(null);
  };

  async function previewDates() {
    if (!formRef.current) {
      return;
    }

    setPreviewing(true);
    setMessage(null);
    setPreview(null);

    try {
      const nextPreview = await previewBatchMutation(new FormData(formRef.current));
      setPreview(nextPreview);
      setMessage({
        message:
          nextPreview.duplicateDates.length > 0
            ? t("someDatesExist")
            : t("previewShows", { count: nextPreview.items.length }),
        tone: nextPreview.duplicateDates.length > 0 ? "error" : "success",
      });
    } catch (error) {
      setMessage({
        message: error instanceof Error ? error.message : t("previewFailed"),
        tone: "error",
      });
    } finally {
      setPreviewing(false);
    }
  }

  return (
    <form
      ref={formRef}
      action={createBatchMutation}
      className="space-y-6"
      onChange={clearPreview}
    >
      <input name="event_kind" type="hidden" value={eventKind} />
      <section className="space-y-4">
        <h2 className="font-semibold text-slate-950">{t("whatCreating")}</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="block">
            <span className="text-sm font-semibold text-slate-800">{t("eventType")}</span>
            <p className={`${inputClass} flex items-center`}>
              {eventKind === "rehearsal" ? rehearsals("title") : t("otherActivity")}
            </p>
          </div>
          <label className="block">
            <span className="text-sm font-semibold text-slate-800">{common("title")}</span>
            <input
              className={inputClass}
              defaultValue={
                eventKind === "rehearsal"
                  ? t("weeklyRehearsal")
                  : t("otherActivity")
              }
              name="title"
              required
            />
          </label>
        </div>
        {eventKind === "rehearsal" ? (
          <div className="space-y-4">
            <label className="block">
              <span className="text-sm font-semibold text-slate-800">{t("rehearsalType")}</span>
              <select
                className={inputClass}
                name="rehearsal_type"
                onChange={(event) => setRehearsalType(event.target.value as RehearsalType)}
                value={rehearsalType}
              >
                {REHEARSAL_TYPES.map((type) => (
                  <option key={type.value} value={type.value}>
                    {t(`rehearsalTypes.${type.value}`)}
                  </option>
                ))}
              </select>
            </label>
            <VoiceGroupAudienceFields
              sectional={rehearsalType === "sectional"}
              voiceGroups={voiceGroups}
            />
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="text-sm font-semibold text-slate-800">{t("activityType")}</span>
              <select className={inputClass} name="calendar_event_type" defaultValue="other">
                {calendarEventTypeOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {calendar(`eventTypes.${option.value}`)}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-sm font-semibold text-slate-800">{common("visibility")}</span>
              <select className={inputClass} name="visibility" defaultValue="members">
                <option value="members">{common("members")}</option>
                <option value="admins">{common("admins")}</option>
              </select>
            </label>
          </div>
        )}
      </section>

      <section className="space-y-4">
        <h2 className="font-semibold text-slate-950">{t("dateRange")}</h2>
        <div className="grid gap-4 sm:grid-cols-3">
          <label className="block">
            <span className="text-sm font-semibold text-slate-800">{t("startDate")}</span>
            <input className={inputClass} name="start_date" type="date" required />
          </label>
          <label className="block">
            <span className="text-sm font-semibold text-slate-800">{t("weekday")}</span>
            <select className={inputClass} name="weekday" defaultValue="1">
              {weekdayOptions.map((weekday) => (
                <option key={weekday.value} value={weekday.value}>
                  {t(`weekdays.${weekday.value}`)}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="text-sm font-semibold text-slate-800">{t("stopBy")}</span>
            <select
              className={inputClass}
              name="limit_mode"
              onChange={(event) => setLimitMode(event.target.value)}
              value={limitMode}
            >
              <option value="end_date">{t("endDate")}</option>
              <option value="occurrences">{t("numberOfDates")}</option>
            </select>
          </label>
        </div>
        {limitMode === "end_date" ? (
          <label className="block max-w-sm">
            <span className="text-sm font-semibold text-slate-800">{t("endDate")}</span>
            <input className={inputClass} name="end_date" type="date" />
          </label>
        ) : (
          <label className="block max-w-sm">
            <span className="text-sm font-semibold text-slate-800">{t("numberOfDates")}</span>
            <input className={inputClass} min={1} max={80} name="occurrence_count" type="number" />
          </label>
        )}
      </section>

      <section className="space-y-4">
        <h2 className="font-semibold text-slate-950">{t("timeAndPlace")}</h2>
        <div className="grid gap-4 sm:grid-cols-3">
          <label className="block">
            <span className="text-sm font-semibold text-slate-800">{t("startTime")}</span>
            <input className={inputClass} name="start_time" type="time" defaultValue="12:15" required />
          </label>
          <label className="block">
            <span className="text-sm font-semibold text-slate-800">{t("endTime")}</span>
            <input className={inputClass} name="end_time" type="time" defaultValue="13:00" required />
          </label>
          <label className="block">
            <span className="text-sm font-semibold text-slate-800">{common("location")}</span>
            <input className={inputClass} name="location" />
          </label>
        </div>
        <label className="block">
          <span className="text-sm font-semibold text-slate-800">{common("notes")}</span>
          <textarea className={textAreaClass} name="description" rows={4} />
        </label>
      </section>

      <section className="space-y-4">
        <h2 className="font-semibold text-slate-950">{t("datesToSkip")}</h2>
        <label className="block">
          <span className="text-sm font-semibold text-slate-800">{t("skipDates")}</span>
          <textarea
            className={textAreaClass}
            name="skip_dates"
            placeholder="2026-10-20&#10;2026-11-03"
            rows={4}
          />
        </label>
      </section>

      <section className="space-y-4">
        <h2 className="font-semibold text-slate-950">{t("preview")}</h2>
        {message ? <AdminInlineFeedback feedback={message} /> : null}
        <button
          className="min-h-12 rounded-lg border border-slate-300 px-5 py-3 font-semibold text-slate-900 disabled:opacity-60"
          disabled={previewing}
          type="button"
          onClick={previewDates}
        >
          {previewing ? t("previewing") : t("previewDates")}
        </button>

        {preview ? (
          <div className="space-y-3">
            {preview.skippedDates.length > 0 ? (
              <p className="text-sm text-slate-600">
                {t("skippedDates", { dates: preview.skippedDates.join(", ") })}
              </p>
            ) : null}
            <div className="divide-y divide-[var(--workspace-border)] overflow-hidden rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] sm:hidden">
              {preview.items.map((item) => (
                <article className="space-y-2 p-3" key={item.date}>
                  <div className="flex items-start justify-between gap-3">
                    <p className="font-semibold text-[var(--workspace-text)]">{item.weekday}, {item.date}</p>
                    <span className={`text-xs font-semibold ${item.duplicate ? "text-[var(--workspace-danger)]" : "text-[var(--workspace-success)]"}`}>
                      {item.duplicate ? t("alreadyExists") : t("ready")}
                    </span>
                  </div>
                  <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm text-[var(--workspace-text-muted)]">
                    <dt className="font-semibold">{common("time")}</dt>
                    <dd>{item.startTime}-{item.endTime}</dd>
                    <dt className="font-semibold">{common("title")}</dt>
                    <dd>{item.title}</dd>
                    <dt className="font-semibold">{common("location")}</dt>
                    <dd>{item.location ?? t("noLocation")}</dd>
                  </dl>
                </article>
              ))}
            </div>
            <div className="workspace-scrollbar hidden overflow-x-auto rounded-xl border border-slate-200 bg-white sm:block">
              <table className="w-full min-w-[620px] text-left text-sm">
                <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-3">{common("date")}</th>
                    <th className="px-4 py-3">{common("time")}</th>
                    <th className="px-4 py-3">{common("title")}</th>
                    <th className="px-4 py-3">{common("location")}</th>
                    <th className="px-4 py-3">{common("status")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {preview.items.map((item) => (
                    <tr key={item.date}>
                      <td className="px-4 py-3 font-medium text-slate-950">
                        {item.weekday}, {item.date}
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        {item.startTime}-{item.endTime}
                      </td>
                      <td className="px-4 py-3 text-slate-700">{item.title}</td>
                      <td className="px-4 py-3 text-slate-700">{item.location ?? t("noLocation")}</td>
                      <td className="px-4 py-3">
                        {item.duplicate ? (
                          <span className="font-semibold text-red-700">{t("alreadyExists")}</span>
                        ) : (
                          <span className="text-slate-500">{t("ready")}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}
      </section>

      <PendingSubmitButton
        className="min-h-12 rounded-lg bg-teal-700 px-5 py-3 font-semibold text-white disabled:opacity-60"
        disabled={!preview || preview.duplicateDates.length > 0}
        pendingLabel={t("creatingEvents")}
      >
        <span aria-hidden="true" className="mr-2 text-lg leading-none">+</span>
        {t("createEvents")}
      </PendingSubmitButton>
    </form>
  );
}

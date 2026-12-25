import { getTranslations } from "next-intl/server";
import { BackLink } from "@/components/BackLink";
import { T } from "@/components/T";
import { retentionDateToCutoffIso } from "@/lib/calendar-retention";
import { pastCalendarPeriodOrFilter } from "@/lib/calendar-period";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";

export type SearchParams = {
  saved?: string;
  cleaned?: string;
  archived_rehearsals?: string;
  archived_calendar_events?: string;
  hidden_rehearsals?: string;
  hidden_calendar_events?: string;
  deleted?: string;
  deleted_rehearsals?: string;
  deleted_calendar_events?: string;
};

type RetentionAction = (formData: FormData) => void | Promise<void>;

export async function CalendarRetentionPageContent({
  backHref,
  deleteAction,
  params,
  runCleanupAction,
  savePolicyAction,
  supabase,
}: {
  backHref: string;
  deleteAction: RetentionAction;
  params: SearchParams;
  runCleanupAction: RetentionAction;
  savePolicyAction: RetentionAction;
  supabase: SupabaseClient<Database>;
}) {
  const t = await getTranslations("admin.calendarRetention");
  const { data: policy } = await supabase
    .from("calendar_retention_policy")
    .select("*")
    .maybeSingle();
  const archiveCutoff = retentionDateToCutoffIso(policy?.archive_before);
  const memberHideCutoff = retentionDateToCutoffIso(policy?.member_hide_before);
  const adminDeleteCutoff = retentionDateToCutoffIso(policy?.admin_delete_before);
  const [
    { count: rehearsalsToArchive },
    { count: calendarEventsToArchive },
    { count: rehearsalsToHide },
    { count: calendarEventsToHide },
    { count: rehearsalsToDelete },
    { count: calendarEventsToDelete },
  ] = await Promise.all([
    countRehearsalsToArchive(supabase, archiveCutoff),
    countCalendarEventsToArchive(supabase, archiveCutoff),
    countRehearsalsToHide(supabase, memberHideCutoff),
    countCalendarEventsToHide(supabase, memberHideCutoff),
    countRehearsalsToDelete(supabase, adminDeleteCutoff),
    countCalendarEventsToDelete(supabase, adminDeleteCutoff),
  ]);
  const cleanedNotice =
    params.cleaned === "1"
      ? t("cleanedNotice", {
          archivedRehearsals: Number(params.archived_rehearsals ?? 0),
          archivedCalendarEvents: Number(params.archived_calendar_events ?? 0),
          hiddenRehearsals: Number(params.hidden_rehearsals ?? 0),
          hiddenCalendarEvents: Number(params.hidden_calendar_events ?? 0),
        })
      : null;
  const deletedNotice =
    params.deleted === "1"
      ? t("deletedNotice", {
          deletedRehearsals: Number(params.deleted_rehearsals ?? 0),
          deletedCalendarEvents: Number(params.deleted_calendar_events ?? 0),
        })
      : null;

  return (
      <div className="space-y-6">
        <BackLink href={backHref}><T id="admin.backToAdminCalendar" /></BackLink>
        <header>
          <h1 className="text-2xl font-bold text-slate-950">
            <T id="admin.calendarRetention.title" />
          </h1>
          <p className="mt-2 max-w-3xl text-slate-600">
            <T id="admin.calendarRetention.description" />
          </p>
        </header>

        <FeedbackNotice
          cleanedNotice={cleanedNotice}
          deletedNotice={deletedNotice}
          saved={params.saved === "1"}
        />

        <section className="rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-4 shadow-[var(--workspace-shadow)] sm:p-5">
          <h2 className="text-lg font-semibold text-slate-950">
            <T id="admin.calendarRetention.policyTitle" />
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            <T id="admin.calendarRetention.policyDescription" />
          </p>
          <form action={savePolicyAction} className="mt-5 space-y-4">
            <div className="grid gap-4 sm:grid-cols-3">
              <label className="block">
                <span className="text-sm font-semibold text-slate-800">
                  <T id="admin.calendarRetention.archiveBefore" />
                </span>
                <input
                  className="mt-2 min-h-12 w-full rounded-lg border border-slate-300 bg-white px-4 text-base outline-none focus:border-slate-500"
                  defaultValue={policy?.archive_before ?? ""}
                  name="archive_before"
                  required
                  type="date"
                />
                <span className="mt-1 block text-sm text-slate-500">
                  <T id="admin.calendarRetention.archiveBeforeHelp" />
                </span>
              </label>
              <label className="block">
                <span className="text-sm font-semibold text-slate-800">
                  <T id="admin.calendarRetention.memberHideBefore" />
                </span>
                <input
                  className="mt-2 min-h-12 w-full rounded-lg border border-slate-300 bg-white px-4 text-base outline-none focus:border-slate-500"
                  defaultValue={policy?.member_hide_before ?? ""}
                  name="member_hide_before"
                  required
                  type="date"
                />
                <span className="mt-1 block text-sm text-slate-500">
                  <T id="admin.calendarRetention.memberHideBeforeHelp" />
                </span>
              </label>
              <label className="block">
                <span className="text-sm font-semibold text-slate-800">
                  <T id="admin.calendarRetention.adminDeleteBefore" />
                </span>
                <input
                  className="mt-2 min-h-12 w-full rounded-lg border border-slate-300 bg-white px-4 text-base outline-none focus:border-slate-500"
                  defaultValue={policy?.admin_delete_before ?? ""}
                  name="admin_delete_before"
                  type="date"
                />
                <span className="mt-1 block text-sm text-slate-500">
                  <T id="admin.calendarRetention.adminDeleteBeforeHelp" />
                </span>
              </label>
            </div>
            <button className="min-h-12 rounded-lg bg-teal-700 px-5 py-3 font-semibold text-white">
              <T id="admin.calendarRetention.savePolicy" />
            </button>
          </form>
        </section>

        <section className="rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface-muted)] p-4 sm:p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h2 className="text-lg font-semibold text-slate-950">
                <T id="admin.calendarRetention.previewTitle" />
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                <T id="admin.calendarRetention.previewDescription" />
              </p>
            </div>
          </div>
          <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <RetentionCount label={t("rehearsalsToArchive")} value={rehearsalsToArchive ?? 0} />
            <RetentionCount
              label={t("calendarEventsToArchive")}
              value={calendarEventsToArchive ?? 0}
            />
            <RetentionCount label={t("rehearsalsToHide")} value={rehearsalsToHide ?? 0} />
            <RetentionCount
              label={t("calendarEventsToHide")}
              value={calendarEventsToHide ?? 0}
            />
          </div>
          <form action={runCleanupAction} className="mt-5 space-y-4">
            <label className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm font-semibold text-amber-950">
              <input
                className="mt-0.5 h-5 w-5 accent-teal-700"
                name="confirm_cleanup"
                required
                type="checkbox"
              />
              <span><T id="admin.calendarRetention.confirmCleanup" /></span>
            </label>
            <button className="min-h-12 rounded-lg bg-slate-950 px-5 py-3 font-semibold text-white">
              <T id="admin.calendarRetention.runCleanup" />
            </button>
          </form>
        </section>

        <section className="rounded-lg border border-red-200 bg-white p-5 shadow-sm">
          <h2 className="text-lg font-semibold text-red-900">
            <T id="admin.calendarRetention.deleteTitle" />
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            <T id="admin.calendarRetention.deleteDescription" />
          </p>
          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            <RetentionCount label={t("rehearsalsToDelete")} value={rehearsalsToDelete ?? 0} />
            <RetentionCount
              label={t("calendarEventsToDelete")}
              value={calendarEventsToDelete ?? 0}
            />
          </div>
          <form action={deleteAction} className="mt-5 space-y-4">
            <label className="flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-950">
              <input
                className="mt-0.5 h-5 w-5 accent-red-700"
                name="confirm_delete"
                required
                type="checkbox"
              />
              <span><T id="admin.calendarRetention.confirmDelete" /></span>
            </label>
            <button className="min-h-12 rounded-lg bg-red-700 px-5 py-3 font-semibold text-white">
              <T id="admin.calendarRetention.runDelete" />
            </button>
          </form>
        </section>
      </div>
  );
}

function RetentionCount({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
      <p className="text-sm font-semibold text-slate-600">{label}</p>
      <p className="mt-1 text-2xl font-bold text-slate-950">{value}</p>
    </div>
  );
}

function FeedbackNotice({
  cleanedNotice,
  deletedNotice,
  saved,
}: {
  cleanedNotice: string | null;
  deletedNotice: string | null;
  saved: boolean;
}) {
  if (saved) {
    return (
      <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-900">
        <T id="admin.calendarRetention.savedNotice" />
      </p>
    );
  }

  if (cleanedNotice) {
    return (
      <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-900">
        {cleanedNotice}
      </p>
    );
  }

  if (deletedNotice) {
    return (
      <p className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-950">
        {deletedNotice}
      </p>
    );
  }

  return null;
}

function countRehearsalsToArchive(
  supabase: SupabaseClient<Database>,
  cutoff: string | null,
) {
  if (!cutoff) {
    return Promise.resolve({ count: 0 });
  }

  return supabase
    .from("rehearsals")
    .select("id", { count: "exact", head: true })
    .or(pastCalendarPeriodOrFilter(cutoff))
    .is("archived_at", null);
}

function countCalendarEventsToArchive(
  supabase: SupabaseClient<Database>,
  cutoff: string | null,
) {
  if (!cutoff) {
    return Promise.resolve({ count: 0 });
  }

  return supabase
    .from("calendar_events")
    .select("id", { count: "exact", head: true })
    .or(pastCalendarPeriodOrFilter(cutoff))
    .is("archived_at", null);
}

function countRehearsalsToHide(
  supabase: SupabaseClient<Database>,
  cutoff: string | null,
) {
  if (!cutoff) {
    return Promise.resolve({ count: 0 });
  }

  return supabase
    .from("rehearsals")
    .select("id", { count: "exact", head: true })
    .or(pastCalendarPeriodOrFilter(cutoff))
    .is("member_hidden_at", null);
}

function countCalendarEventsToHide(
  supabase: SupabaseClient<Database>,
  cutoff: string | null,
) {
  if (!cutoff) {
    return Promise.resolve({ count: 0 });
  }

  return supabase
    .from("calendar_events")
    .select("id", { count: "exact", head: true })
    .or(pastCalendarPeriodOrFilter(cutoff))
    .is("member_hidden_at", null);
}

function countRehearsalsToDelete(
  supabase: SupabaseClient<Database>,
  cutoff: string | null,
) {
  if (!cutoff) {
    return Promise.resolve({ count: 0 });
  }

  return supabase
    .from("rehearsals")
    .select("id", { count: "exact", head: true })
    .or(pastCalendarPeriodOrFilter(cutoff))
    .not("member_hidden_at", "is", null);
}

function countCalendarEventsToDelete(
  supabase: SupabaseClient<Database>,
  cutoff: string | null,
) {
  if (!cutoff) {
    return Promise.resolve({ count: 0 });
  }

  return supabase
    .from("calendar_events")
    .select("id", { count: "exact", head: true })
    .or(pastCalendarPeriodOrFilter(cutoff))
    .not("member_hidden_at", "is", null);
}

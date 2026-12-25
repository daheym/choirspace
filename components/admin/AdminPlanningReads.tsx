import type { ReactNode } from "react";
import { splitAdminCalendarEvents } from "@/lib/admin/list-views";
import Link from "next/link";
import { PrivateRehearsalNotes } from "@/components/rehearsals/PrivateRehearsalNotes";
import { getLocale, getTranslations } from "next-intl/server";
import { AdminActionMenu } from "@/components/AdminActionMenu";
import { concertAudienceNames } from "@/lib/concerts/audience";
import { AdminConcertPublicationForm } from "@/components/AdminConcertPublicationForm";
import { DeleteRehearsalForm } from "@/components/AdminForms";
import {
  DeleteCalendarEventForm,
  DeleteProjectForm,
} from "@/components/EventAdminForms";
import { AdminRehearsalStatusForm } from "@/components/AdminRehearsalStatusForm";
import { BackLink } from "@/components/BackLink";
import {
  AdminHeaderActions,
  AdminHeaderOverflowMenu,
} from "@/components/AdminHeaderActions";
import { AdminCreateLink } from "@/components/admin/AdminCreateLink";
import {
  WorkspaceActionLink,
  WorkspaceEmptyState,
  WorkspaceList,
  WorkspaceModule,
  WorkspacePageHeader,
  WorkspaceSection,
  WorkspaceSectionHeader,
  WorkspaceStat,
  WorkspaceStatusChip,
  WorkspaceToolbar,
} from "@/components/workspace/Workspace";
import type {
  AdminCalendarDetailModel,
  AdminCalendarModel,
  AdminConcertDetailModel,
  AdminConcertsModel,
  AdminRehearsalDetailModel,
  AdminRehearsalsModel,
} from "@/lib/admin/planning";
import { calendarEventFormType } from "@/lib/calendar";
import { hasCalendarPeriodEnded } from "@/lib/calendar-period";
import { isRehearsalType } from "@/lib/rehearsals";
import { voiceAudienceLabel } from "@/lib/voice-groups";
import { formatDateTime } from "@/lib/format";
import { buildOrganizationScopedPath } from "@/lib/access/organization-route";
import {
  buildEnsembleAdminRehearsalsPath,
  buildEnsembleRehearsalsPath,
} from "@/lib/access/ensemble-route";

// Calendar and Concert rows expose explicit Edit actions, so their descriptive
// content stays inert while still filling the space beside the action menu.
const listItemContentClass = "min-w-0 flex-1 px-4 py-3";

/** Let mobile text use the whole row; keep desktop actions at the trailing edge. */
const listRowClass = "flex flex-col items-stretch sm:flex-row sm:items-start sm:gap-2";
const listRowActionsClass = "shrink-0 self-end px-4 pb-3 sm:self-start sm:py-3 sm:pl-0 sm:pr-3";
const actionMenuLinkClass =
  "block whitespace-nowrap rounded-md px-3 py-2.5 text-sm font-semibold text-[var(--workspace-text)] hover:bg-[var(--workspace-surface-muted)]";
const actionMenuDangerClass =
  "min-h-10 w-full rounded-md px-3 py-2.5 text-left text-sm font-semibold text-[var(--workspace-danger)] hover:bg-[var(--workspace-danger-soft)]";
/** Primary per-row action, sitting left of the row's overflow menu. */
const rowPrimaryActionClass =
  "inline-flex min-h-11 shrink-0 items-center justify-center whitespace-nowrap rounded-lg bg-[var(--workspace-accent)] px-4 py-2 text-sm font-semibold text-[var(--workspace-on-accent)] hover:bg-[var(--workspace-accent-hover)]";

export async function AdminCalendarReadPage({
  model,
  view = "upcoming",
}: {
  model: AdminCalendarModel;
  view?: "archived" | "upcoming";
}) {
  const [t, navigation, admin, calendar, buttons, locale] = await Promise.all([
    getTranslations("adminRead"),
    getTranslations("navigation"),
    getTranslations("admin"),
    getTranslations("calendar"),
    getTranslations("buttons"),
    getLocale(),
  ]);
  const groupedEvents = splitAdminCalendarEvents(model.events);
  const events = groupedEvents[view];

  return (
    <div className="space-y-6">
      <WorkspacePageHeader
        actions={
          <AdminHeaderActions>
            <WorkspaceActionLink
              className="col-span-2 w-full whitespace-nowrap lg:order-1 lg:w-auto"
              href={adminPath(model.organizationId, "calendar", "new")}
              variant="primary"
            >
              <span aria-hidden="true" className="text-lg leading-none">
                +
              </span>
              {admin("createCalendarEvent")}
            </WorkspaceActionLink>
            <WorkspaceActionLink
              className="min-w-0 whitespace-nowrap lg:order-2"
              href={adminPath(model.organizationId, "calendar", "batch")}
            >
              <span aria-hidden="true" className="text-lg leading-none">
                +
              </span>
              {admin("createSeveralDates")}
            </WorkspaceActionLink>
            <AdminHeaderOverflowMenu ariaLabel={admin("more")}>
              <Link
                className="block whitespace-nowrap rounded-md px-3 py-2.5 text-sm font-semibold text-[var(--workspace-text)] hover:bg-[var(--workspace-surface-muted)]"
                href={adminPath(model.organizationId, "calendar", "retention")}
              >
                {admin("calendarRetention.policyTitle")}
              </Link>
            </AdminHeaderOverflowMenu>
          </AdminHeaderActions>
        }
        description={admin("calendarEventsDescription")}
        title={navigation("calendar")}
      />
      <WorkspaceToolbar>
        <nav aria-label={t("calendarViews")} className="flex flex-wrap gap-1">
          <Tab active={view === "upcoming"} href={adminPath(model.organizationId, "calendar")} label={t("upcomingCount", { count: groupedEvents.upcoming.length })} />
          <Tab active={view === "archived"} href={adminPath(model.organizationId, "calendar", "archive")} label={t("archivedCount", { count: groupedEvents.archived.length })} />
        </nav>
      </WorkspaceToolbar>
      {events.length > 0 ? (
        <WorkspaceList>
          {events.map((event) => {
            const eventType = calendarEventFormType(event);
            const isBreak = eventType === "break";

            return (
            <li
              className={`${listRowClass} border-l-4 ${
                isBreak
                  ? "border-l-[var(--workspace-info)] bg-sky-50"
                  : "border-l-[var(--workspace-warning)] bg-[var(--workspace-surface)]"
              }`}
              key={event.id}
            >
              <div className={listItemContentClass}>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-semibold text-[var(--workspace-text)]">
                      {event.title}
                    </h2>
                    <WorkspaceStatusChip tone={isBreak ? "info" : "warning"}>
                      {calendar(`eventTypes.${eventType}`)}
                    </WorkspaceStatusChip>
                    <WorkspaceStatusChip>
                      {event.visibility === "admins" ? t("adminsOnly") : t("allMembers")}
                    </WorkspaceStatusChip>
                    {event.is_cancelled ? (
                      <WorkspaceStatusChip tone="danger">{t("cancelled")}</WorkspaceStatusChip>
                    ) : null}
                    {event.archived_at ? (
                      <WorkspaceStatusChip>{t("archived")}</WorkspaceStatusChip>
                    ) : null}
                  </div>
                  <p className="mt-1 text-sm text-[var(--workspace-text-muted)]">
                    {formatDateTime(event.starts_at, locale)}
                  </p>
                  <p className="mt-1 text-sm text-[var(--workspace-text-muted)]">
                    {event.location ?? t("notConfigured")}
                  </p>
                </div>
              </div>
              <div className={`${listRowActionsClass} flex items-center gap-2`}>
                <Link
                  className={rowPrimaryActionClass}
                  href={adminPath(model.organizationId, "calendar", event.id)}
                >
                  {buttons("edit")}
                </Link>
                <AdminActionMenu>
                  <div className="border-t border-[var(--workspace-border)] pt-1">
                    <DeleteCalendarEventForm
                      className={actionMenuDangerClass}
                      event={event}
                    />
                  </div>
                </AdminActionMenu>
              </div>
            </li>
            );
          })}
        </WorkspaceList>
      ) : (
        <WorkspaceEmptyState icon="calendar">{t("empty")}</WorkspaceEmptyState>
      )}
    </div>
  );
}

export async function AdminCalendarDetailReadPage({
  model,
}: {
  model: AdminCalendarDetailModel;
}) {
  const [t, locale] = await Promise.all([getTranslations("adminRead"), getLocale()]);
  const calendar = await getTranslations("calendar");
  const { event } = model;

  return (
    <div className="space-y-6">
      <BackLink href={adminPath(model.organizationId, "calendar")}>
        {t("backToCalendar")}
      </BackLink>
      <WorkspacePageHeader
        description={event.description}
        eyebrow={t("calendarEvent")}
        title={event.title}
      >
        <div className="mt-3 flex flex-wrap gap-2">
          <WorkspaceStatusChip>
            {event.visibility === "admins" ? t("adminsOnly") : t("allMembers")}
          </WorkspaceStatusChip>
          {event.is_cancelled ? (
            <WorkspaceStatusChip tone="danger">{t("cancelled")}</WorkspaceStatusChip>
          ) : null}
          {event.archived_at ? <WorkspaceStatusChip>{t("archived")}</WorkspaceStatusChip> : null}
        </div>
      </WorkspacePageHeader>
      <WorkspaceModule>
        <dl className="grid gap-4 text-sm sm:grid-cols-2">
          <Detail label={t("startsAt")} value={formatDateTime(event.starts_at, locale)} />
          <Detail label={t("endsAt")} value={event.ends_at ? formatDateTime(event.ends_at, locale) : t("notConfigured")} />
          <Detail label={t("location")} value={event.location ?? t("notConfigured")} />
          <Detail label={t("eventType")} value={calendar(`eventTypes.${calendarEventFormType(event)}`)} />
        </dl>
      </WorkspaceModule>
    </div>
  );
}

export async function AdminRehearsalsReadPage({
  model,
  view,
}: {
  model: AdminRehearsalsModel;
  view: "archived" | "upcoming";
}) {
  const [t, navigation, admin, audience, calendar, wrapUp, locale] = await Promise.all([
    getTranslations("adminRead"),
    getTranslations("navigation"),
    getTranslations("admin"),
    getTranslations("voiceGroups.audience"),
    getTranslations("calendar"),
    getTranslations("rehearsalWrapUp"),
    getLocale(),
  ]);
  const rehearsals = view === "archived" ? model.archived : model.upcoming;
  const now = new Date();

  return (
    <div className="space-y-6">
      <WorkspacePageHeader
        actions={
          <AdminHeaderActions>
            <WorkspaceActionLink
              className="col-span-2 w-full whitespace-nowrap lg:order-1 lg:w-auto"
              href={adminRehearsalPath(model, "new")}
              variant="primary"
            >
              <span aria-hidden="true" className="text-lg leading-none">
                +
              </span>
              {admin("createRehearsal")}
            </WorkspaceActionLink>
            <WorkspaceActionLink
              className="min-w-0 whitespace-nowrap lg:order-2"
              href={adminRehearsalPath(model, "batch")}
            >
              <span aria-hidden="true" className="text-lg leading-none">
                +
              </span>
              {admin("createSeveralDates")}
            </WorkspaceActionLink>
            <AdminHeaderOverflowMenu ariaLabel={admin("more")}>
              <Link
                className="block whitespace-nowrap rounded-md px-3 py-2.5 text-sm font-semibold text-[var(--workspace-text)] hover:bg-[var(--workspace-surface-muted)]"
                href={adminPath(model.organizationId, "calendar", "retention")}
              >
                {admin("calendarRetention.policyTitle")}
              </Link>
            </AdminHeaderOverflowMenu>
          </AdminHeaderActions>
        }
        description={admin("rehearsalsDescription")}
        title={navigation("rehearsals")}
      />
      <WorkspaceToolbar>
        <nav aria-label={t("rehearsalViews")} className="flex flex-wrap gap-1">
          <Tab
            active={view === "upcoming"}
            href={adminRehearsalPath(model)}
            label={t("upcomingCount", { count: model.upcoming.length })}
          />
          <Tab
            active={view === "archived"}
            href={adminRehearsalPath(model, "archive")}
            label={t("archivedCount", { count: model.archived.length })}
          />
        </nav>
      </WorkspaceToolbar>
      {rehearsals.length > 0 ? (
        <WorkspaceList>
          {rehearsals.map(({ attendedCount, rehearsal }) => (
            <li
              className={`${listRowClass} border-l-4 ${
                rehearsal.is_cancelled
                  ? "border-l-[var(--workspace-danger)] bg-red-50"
                  : "border-l-[var(--workspace-accent)] bg-[var(--workspace-surface)]"
              }`}
              key={rehearsal.id}
            >
              <div className="min-w-0 flex-1 px-4 py-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-semibold text-[var(--workspace-text)]">
                        {formatDateTime(rehearsal.starts_at, locale)}
                      </h2>
                      <WorkspaceStatusChip tone="accent">
                        {admin(
                          `batchCalendar.rehearsalTypes.${
                            rehearsal.type && isRehearsalType(rehearsal.type)
                              ? rehearsal.type
                              : "regular"
                          }`,
                        )}
                      </WorkspaceStatusChip>
                      {rehearsal.audience_scope === "selected" ? (
                        <WorkspaceStatusChip>
                          {voiceAudienceLabel(rehearsal, audience("all"))}
                        </WorkspaceStatusChip>
                      ) : null}
                      {rehearsal.is_cancelled ? (
                        <WorkspaceStatusChip tone="danger">{t("cancelled")}</WorkspaceStatusChip>
                      ) : null}
                      {rehearsal.archived_at ? (
                        <WorkspaceStatusChip>
                          {admin("calendarRetention.archivedBadge")}
                        </WorkspaceStatusChip>
                      ) : null}
                      {rehearsal.member_hidden_at ? (
                        <WorkspaceStatusChip tone="warning">
                          {admin("calendarRetention.hiddenBadge")}
                        </WorkspaceStatusChip>
                      ) : null}
                    </div>
                    <p className="mt-1 text-sm text-[var(--workspace-text-muted)]">
                      {rehearsal.location || admin("batchCalendar.noLocation")}
                    </p>
                    <p className="mt-1 text-sm text-[var(--workspace-text-muted)]">
                      {rehearsal.archived_at
                        ? admin("rehearsalStatus.archiveNotesAdded")
                        : rehearsal.is_cancelled
                          ? calendar("cancelled")
                          : hasCalendarPeriodEnded(
                                rehearsal.starts_at,
                                rehearsal.ends_at,
                                now,
                              )
                            ? admin("rehearsalStatus.past")
                            : admin("rehearsalStatus.upcoming")}
                    </p>
                  </div>
                  <p className="text-sm text-[var(--workspace-text-muted)]">
                    {t("attendanceCount", { attended: attendedCount, total: model.memberCount })}
                  </p>
                </div>
              </div>
              <div className={`${listRowActionsClass} flex items-center gap-2`}>
                <Link
                  className={rowPrimaryActionClass}
                  href={rehearsalPreviewHref(
                    model.organizationId,
                    model.ensembleId,
                    rehearsal.id,
                    view,
                  )}
                >
                  {admin("preview")}
                </Link>
                <AdminActionMenu>
                  <Link
                    className={actionMenuLinkClass}
                    href={adminRehearsalPath(model, rehearsal.id)}
                  >
                    {admin("editRehearsal")}
                  </Link>
                  {!rehearsal.is_cancelled && hasCalendarPeriodEnded(rehearsal.starts_at, rehearsal.ends_at, now) ? (
                    <Link
                      className={actionMenuLinkClass}
                      href={adminRehearsalPath(model, rehearsal.id, "wrap-up")}
                    >
                      {wrapUp(rehearsal.archived_at ? "reopenAction" : "action")}
                    </Link>
                  ) : null}
                  {hasCalendarPeriodEnded(rehearsal.starts_at, rehearsal.ends_at, now) ? (
                    <Link
                      className={actionMenuLinkClass}
                      href={adminRehearsalPath(
                        model,
                        rehearsal.id,
                        "archive-notes",
                      )}
                    >
                      {admin("archiveNotes")}
                    </Link>
                  ) : null}
                  <div className="rounded-md px-3 py-2.5 hover:bg-[var(--workspace-surface-muted)]">
                    <AdminRehearsalStatusForm
                      isCancelled={rehearsal.is_cancelled === true}
                      rehearsalId={rehearsal.id}
                    />
                  </div>
                  <div className="mt-1 border-t border-[var(--workspace-border)] pt-1">
                    <DeleteRehearsalForm
                      className={actionMenuDangerClass}
                      rehearsal={rehearsal}
                    />
                  </div>
                </AdminActionMenu>
              </div>
            </li>
          ))}
        </WorkspaceList>
      ) : (
        <WorkspaceEmptyState icon="microphone">{t("empty")}</WorkspaceEmptyState>
      )}
    </div>
  );
}

export async function AdminRehearsalDetailReadPage({
  model,
}: {
  model: AdminRehearsalDetailModel;
}) {
  const [t, locale] = await Promise.all([getTranslations("adminRead"), getLocale()]);
  const rehearsalTypes = await getTranslations("admin.batchCalendar.rehearsalTypes");
  const { rehearsal } = model;
  const notes = [
    [t("plannedNotes"), rehearsal.planned_notes],
    [t("archiveSummary"), rehearsal.archive_summary],
    [t("workedOnNotes"), rehearsal.worked_on_notes],
    [t("correctionNotes"), rehearsal.correction_notes],
    [t("homeworkNotes"), rehearsal.homework_notes],
  ].filter((item): item is [string, string] => Boolean(item[1]));

  return (
    <div className="space-y-6">
      <BackLink href={adminRehearsalPath(model)}>
        {t("backToRehearsals")}
      </BackLink>
      <WorkspacePageHeader
        description={rehearsal.description}
        eyebrow={rehearsalTypes(isRehearsalType(rehearsal.type) ? rehearsal.type : "regular")}
        title={formatDateTime(rehearsal.starts_at, locale)}
      >
        <div className="mt-3 flex flex-wrap gap-2">
          <WorkspaceStatusChip>
            {rehearsal.audience_scope === "selected" ? t("selectedVoices") : t("allMembers")}
          </WorkspaceStatusChip>
          {rehearsal.is_cancelled ? (
            <WorkspaceStatusChip tone="danger">{t("cancelled")}</WorkspaceStatusChip>
          ) : null}
          {rehearsal.archived_at ? <WorkspaceStatusChip>{t("archived")}</WorkspaceStatusChip> : null}
        </div>
      </WorkspacePageHeader>
      <section className="grid grid-cols-2 gap-3 [overflow-wrap:anywhere] sm:grid-cols-4 sm:gap-4">
        <WorkspaceStat label={t("attendanceRecorded")} value={model.attendance.recorded} />
        <WorkspaceStat label={t("attended")} value={model.attendance.attended} />
        <WorkspaceStat label={t("detailViewed")} value={model.engagement.detailViewed} />
        <WorkspaceStat label={t("notesViewed")} value={model.engagement.notesViewed} />
      </section>
      <WorkspaceModule>
        <dl className="grid gap-4 text-sm sm:grid-cols-2">
          <Detail label={t("location")} value={rehearsal.location ?? t("notConfigured")} />
          <Detail label={t("endsAt")} value={rehearsal.ends_at ? formatDateTime(rehearsal.ends_at, locale) : t("notConfigured")} />
        </dl>
      </WorkspaceModule>
      {notes.length > 0 ? (
        <WorkspaceSection>
          <WorkspaceSectionHeader title={t("notes")} />
          <div className="grid gap-3 sm:grid-cols-2">
            {notes.map(([title, value]) => (
              <WorkspaceModule key={title}>
                <h3 className="font-semibold text-[var(--workspace-text)]">{title}</h3>
                <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-[var(--workspace-text-muted)]">
                  {value}
                </p>
              </WorkspaceModule>
            ))}
          </div>
        </WorkspaceSection>
      ) : null}
      {model.privateNotes ? (
        <PrivateRehearsalNotes>
          <p className="whitespace-pre-wrap break-words text-sm leading-6">{model.privateNotes}</p>
        </PrivateRehearsalNotes>
      ) : null}
      <WorkspaceSection>
        <WorkspaceSectionHeader title={t("linkedPieces")} />
        {(rehearsal.rehearsal_pieces ?? []).length > 0 ? (
          <WorkspaceList>
            {(rehearsal.rehearsal_pieces ?? []).map((link, index) => (
              <li className="px-4 py-3" key={`${link.piece_id ?? "missing"}-${index}`}>
                <p className="font-semibold text-[var(--workspace-text)]">
                  {link.pieces?.title ?? t("notLinked")}
                </p>
                {link.note || link.worked_on_note ? (
                  <p className="mt-1 text-sm text-[var(--workspace-text-muted)]">
                    {[link.note, link.worked_on_note].filter(Boolean).join(" · ")}
                  </p>
                ) : null}
              </li>
            ))}
          </WorkspaceList>
        ) : (
          <WorkspaceEmptyState>{t("empty")}</WorkspaceEmptyState>
        )}
      </WorkspaceSection>
    </div>
  );
}

export async function AdminConcertsReadPage({
  model,
  view,
}: {
  model: AdminConcertsModel;
  view: "archived" | "upcoming";
}) {
  const [t, navigation, admin, buttons, locale] = await Promise.all([
    getTranslations("adminRead"),
    getTranslations("navigation"),
    getTranslations("admin"),
    getTranslations("buttons"),
    getLocale(),
  ]);
  const concerts = view === "archived" ? model.archived : model.upcoming;

  return (
    <div className="space-y-6">
      <WorkspacePageHeader
        actions={
          <AdminCreateLink
            href={adminPath(model.organizationId, "concerts", "new")}
          />
        }
        description={admin("concertsAdminDescription")}
        title={navigation("concerts")}
      />
      <WorkspaceToolbar>
        <nav aria-label={t("concertViews")} className="flex flex-wrap gap-1">
          <Tab
            active={view === "upcoming"}
            href={adminPath(model.organizationId, "concerts")}
            label={t("upcomingCount", { count: model.upcoming.length })}
          />
          <Tab
            active={view === "archived"}
            href={adminPath(model.organizationId, "concerts", "archive")}
            label={t("archivedCount", { count: model.archived.length })}
          />
        </nav>
      </WorkspaceToolbar>
      {concerts.length > 0 ? (
        <WorkspaceList>
          {concerts.map((concert) => (
            <li className={listRowClass} key={concert.id}>
              <div className={listItemContentClass}>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-semibold text-[var(--workspace-text)]">{concert.title}</h2>
                    <PublicationChip published={concert.is_published} />
                  </div>
                  <p className="mt-1 text-sm text-[var(--workspace-text-muted)]">
                    {concert.starts_at ? formatDateTime(concert.starts_at, locale) : t("notConfigured")}
                  </p>
                  <p className="mt-1 text-sm text-[var(--workspace-text-muted)]">
                    {t("setlistCount", { count: concert.project_pieces?.length ?? 0 })}
                  </p>
                </div>
              </div>
              <div className={`${listRowActionsClass} flex items-center gap-2`}>
                <Link
                  className={rowPrimaryActionClass}
                  href={adminPath(model.organizationId, "concerts", concert.id)}
                >
                  {buttons("edit")}
                </Link>
                <AdminActionMenu>
                  <div className="rounded-md px-3 py-2.5 hover:bg-[var(--workspace-surface-muted)]">
                    <AdminConcertPublicationForm
                      audience={concertAudienceNames(concert)}
                      isPublished={concert.is_published}
                      projectId={concert.id}
                    />
                  </div>
                  <div className="mt-1 border-t border-[var(--workspace-border)] pt-1">
                    <DeleteProjectForm
                      className={actionMenuDangerClass}
                      project={concert}
                    />
                  </div>
                </AdminActionMenu>
              </div>
            </li>
          ))}
        </WorkspaceList>
      ) : (
        <WorkspaceEmptyState icon="users">{t("empty")}</WorkspaceEmptyState>
      )}
    </div>
  );
}

export async function AdminConcertDetailReadPage({
  actions,
  model,
}: {
  actions?: ReactNode;
  model: AdminConcertDetailModel;
}) {
  const [t, locale] = await Promise.all([getTranslations("adminRead"), getLocale()]);
  const { concert } = model;

  return (
    <div className="space-y-6">
      <BackLink href={adminPath(model.organizationId, "concerts")}>
        {t("backToConcerts")}
      </BackLink>
      <WorkspacePageHeader
        actions={actions}
        description={concert.description}
        eyebrow={t("concert")}
        title={concert.title}
      >
        <div className="mt-3 flex flex-wrap gap-2">
          <PublicationChip published={concert.is_published} />
        </div>
      </WorkspacePageHeader>
      <WorkspaceModule>
        <dl className="grid gap-4 text-sm sm:grid-cols-2">
          <Detail label={t("startsAt")} value={concert.starts_at ? formatDateTime(concert.starts_at, locale) : t("notConfigured")} />
          <Detail label={t("location")} value={concert.location ?? t("notConfigured")} />
        </dl>
      </WorkspaceModule>
      <WorkspaceSection>
        <WorkspaceSectionHeader title={t("setlist")} />
        {model.pieces.length > 0 ? (
          <WorkspaceList>
            {model.pieces.map((link) => (
              <li className="px-4 py-3" key={link.piece_id}>
                {link.pieces ? (
                  <Link
                    className="font-semibold text-[var(--workspace-accent-text)] underline underline-offset-2"
                    href={adminPath(model.organizationId, "pieces", link.pieces.slug)}
                  >
                    {link.pieces.title}
                  </Link>
                ) : (
                  <span>{t("notLinked")}</span>
                )}
              </li>
            ))}
          </WorkspaceList>
        ) : (
          <WorkspaceEmptyState>{t("empty")}</WorkspaceEmptyState>
        )}
      </WorkspaceSection>
      <WorkspaceSection>
        <WorkspaceSectionHeader title={t("recordings")} />
        {model.recordings.length > 0 ? (
          <div className="grid gap-3 sm:grid-cols-2">
            {model.recordings.map((recording) => (
              <WorkspaceModule key={recording.id}>
                <Link
                  className="font-semibold text-[var(--workspace-accent-text)] underline underline-offset-2"
                  href={adminPath(model.organizationId, "recordings", recording.id)}
                >
                  {recording.title}
                </Link>
                {recording.signedUrl ? (
                  <audio className="mt-3 w-full" controls preload="metadata" src={recording.signedUrl} />
                ) : null}
              </WorkspaceModule>
            ))}
          </div>
        ) : (
          <WorkspaceEmptyState>{t("empty")}</WorkspaceEmptyState>
        )}
      </WorkspaceSection>
    </div>
  );
}

function Tab({ active, href, label }: { active: boolean; href: string; label: string }) {
  return (
    <Link
      aria-current={active ? "page" : undefined}
      className={`inline-flex min-h-11 items-center rounded-lg px-3 py-2 text-sm font-semibold ${
        active
          ? "bg-[var(--workspace-accent-soft)] text-[var(--workspace-accent-text)]"
          : "text-[var(--workspace-text-muted)] hover:bg-[var(--workspace-surface)]"
      }`}
      href={href}
    >
      {label}
    </Link>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="font-semibold text-[var(--workspace-text-muted)]">{label}</dt>
      <dd className="mt-1 text-[var(--workspace-text)]">{value}</dd>
    </div>
  );
}

async function PublicationChip({ published }: { published: boolean }) {
  const t = await getTranslations("adminRead");
  return (
    <WorkspaceStatusChip tone={published ? "success" : "warning"}>
      {published ? t("published") : t("unpublished")}
    </WorkspaceStatusChip>
  );
}

function adminPath(organizationId: string, ...segments: string[]) {
  return buildOrganizationScopedPath(organizationId, ["admin", ...segments]);
}

/**
 * Member-facing rehearsal page, tagged so it can offer a back link into the
 * administration list the previewer came from.
 */
function rehearsalPreviewHref(
  organizationId: string,
  ensembleId: string,
  rehearsalId: string,
  view: "archived" | "upcoming",
) {
  const params = new URLSearchParams({ from: "admin-rehearsals" });

  if (view === "archived") {
    params.set("view", "archived");
  }

  return `${buildEnsembleRehearsalsPath(
    organizationId,
    ensembleId,
    [rehearsalId],
  )}?${params.toString()}`;
}

function adminRehearsalPath(
  model: Pick<
    AdminRehearsalsModel,
    "ensembleId" | "organizationId"
  >,
  ...segments: string[]
) {
  return buildEnsembleAdminRehearsalsPath(
    model.organizationId,
    model.ensembleId,
    segments,
  );
}

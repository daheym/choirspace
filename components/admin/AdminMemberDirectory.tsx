import { MobileDisclosure } from "@/components/admin/MobileDisclosure";
import Link from "next/link";
import type { ReactNode } from "react";
import { getLocale, getTranslations } from "next-intl/server";
import {
  WorkspaceEmptyState,
  WorkspacePageHeader,
  WorkspaceStat,
  WorkspaceStatusChip,
  WorkspaceToolbar,
} from "@/components/workspace/Workspace";
import { WorkspaceIcon } from "@/components/workspace/WorkspaceIcon";
import { MemberOnboardingActions } from "@/components/admin/MemberOnboardingActions";
import {
  AdminInvitationCard,
  AdminMemberControls,
} from "@/components/admin/AdminMemberControls";
import { formatDateTime } from "@/lib/format";
import type {
  AdminMemberDirectoryMember,
  AdminMemberDirectoryModel,
} from "@/lib/admin/members";
import {
  buildAdminMemberDirectoryProjection,
  getMemberDirectoryDisplayAssignments,
  type AdminMemberDirectoryEnsembleFilter,
  type AdminMemberDirectoryProjection,
  type AdminMemberDirectoryView,
} from "@/lib/admin/member-directory-grouping";
import { buildOrganizationScopedPath } from "@/lib/access/organization-route";

/**
 * `mobileEssential` filters stay on the first row on narrow screens; the rest
 * move into a "More" disclosure so the toolbar does not wrap into a wall of
 * chips on a phone.
 */
const statusFilters = [
  { mobileEssential: true, value: "all" },
  { mobileEssential: true, value: "active" },
  { mobileEssential: false, value: "guests" },
  { mobileEssential: true, value: "pending" },
  { mobileEssential: false, value: "invitations" },
  { mobileEssential: false, value: "inactive" },
  { mobileEssential: false, value: "denied" },
] as const;

const knownActivityTypes = new Set([
  "practice_piece_opened",
  "practice_notes_viewed",
  "assignment_opened",
  "sheet_music_opened",
  "interactive_score_opened",
  "reference_recording_played",
  "calendar_viewed",
  "rehearsal_detail_viewed",
  "concert_detail_viewed",
]);

export type AdminMemberStatusFilter = (typeof statusFilters)[number]["value"];

export function parseAdminMemberStatusFilter(
  value: string | undefined,
): AdminMemberStatusFilter {
  return statusFilters.some((filter) => filter.value === value)
    ? value as AdminMemberStatusFilter
    : "all";
}

export async function AdminMemberDirectory({
  ensembleFilter,
  model,
  statusFilter,
  view,
}: {
  ensembleFilter: AdminMemberDirectoryEnsembleFilter;
  model: AdminMemberDirectoryModel;
  statusFilter: AdminMemberStatusFilter;
  view: AdminMemberDirectoryView;
}) {
  const [adminT, commonT, dashboardT, locale] = await Promise.all([
    getTranslations("admin"),
    getTranslations("common"),
    getTranslations("dashboard"),
    getLocale(),
  ]);
  const members = model.members.filter((member) =>
    memberMatchesFilter(member, statusFilter),
  );
  const membersHref = buildOrganizationScopedPath(model.organizationId, [
    "admin",
    "members",
  ]);
  const projection = buildAdminMemberDirectoryProjection({
    ensembleFilter,
    ensembles: model.ensembles,
    locale,
    members,
    view,
  });
  const memberCardContext = {
    actor: model.actor,
    adminT,
    canManageAdminAuthority:
      model.actor.role === "owner" || model.adminsCanManageAdmins,
    commonT,
    dashboardT,
    ensembles: model.ensembles,
    locale,
  };

  return (
    <div className="space-y-3 sm:space-y-6">
      <WorkspacePageHeader
        actions={
          <MemberOnboardingActions membersHref={membersHref} labels={{
            invite: adminT("bulkMembers.inviteOne"),
            bulk: adminT("bulkMembers.title"),
            create: adminT("memberOnboarding.actions.createUser"),
            guest: adminT("memberOnboarding.actions.createGuest"),
          }} />
        }
        description={adminT("membersPageDescription")}
        title={adminT("members")}
      />

      {model.actor.role === "admin" && !model.adminsCanManageAdmins ? (
        <p className="rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface-muted)] px-4 py-3 text-sm text-[var(--workspace-text-muted)]">
          {adminT("memberOnboarding.adminManagementRestricted")}
        </p>
      ) : null}

      <section className="grid grid-cols-2 gap-2 rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-3 sm:grid-cols-4 sm:gap-5 sm:p-4">
        <WorkspaceStat compactOnMobile label={adminT("active")} value={model.counts.active} />
        <WorkspaceStat
          compactOnMobile
          label={adminT("pendingApproval")}
          value={model.counts.pending}
        />
        <WorkspaceStat
          compactOnMobile
          label={adminT("inactive")}
          value={model.counts.inactive}
        />
        <WorkspaceStat
          compactOnMobile
          label={adminT("memberFilters.guests")}
          value={model.counts.guests}
        />
      </section>

      <MobileDisclosure label={adminT("engagement.title")}>
        <section className="grid gap-5 rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface-muted)] p-4 sm:grid-cols-2">
          <WorkspaceStat
            label={adminT("engagement.activeThisWeek")}
            value={`${model.engagement.activeThisWeek} / ${model.engagement.activeMemberCount}`}
          />
          <WorkspaceStat
            label={adminT("engagement.activeThisMonth")}
            value={`${model.engagement.activeThisMonth} / ${model.engagement.activeMemberCount}`}
          />
        </section>
      </MobileDisclosure>
      <WorkspaceToolbar>
        <nav aria-label={adminT("memberFilters.label")} className="w-full">
          <div className="flex flex-wrap gap-1 sm:hidden">
            {statusFilters
              .filter((filter) => filter.mobileEssential)
              .map((filter) => (
                <MemberStatusFilterLink
                  count={filterCount(model, filter.value)}
                  ensembleFilter={ensembleFilter}
                  filter={filter.value}
                  isActive={statusFilter === filter.value}
                  key={filter.value}
                  label={adminT(`memberFilters.${filter.value}`)}
                  membersHref={membersHref}
                  view={view}
                />
              ))}
            <details
              className="group basis-full"
              open={
                !statusFilters.find((filter) => filter.value === statusFilter)
                  ?.mobileEssential
              }
            >
              <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg border border-[var(--workspace-border)] bg-[var(--workspace-surface)] px-4 py-2 text-sm font-semibold text-[var(--workspace-text)] [&::-webkit-details-marker]:hidden">
                <span
                  aria-hidden="true"
                  className="text-lg leading-none transition-transform group-open:rotate-90"
                >
                  {"›"}
                </span>
                {adminT("more")}
              </summary>
              <div className="mt-1 flex flex-wrap gap-1">
                {statusFilters
                  .filter((filter) => !filter.mobileEssential)
                  .map((filter) => (
                    <MemberStatusFilterLink
                      count={filterCount(model, filter.value)}
                      ensembleFilter={ensembleFilter}
                      filter={filter.value}
                      isActive={statusFilter === filter.value}
                      key={filter.value}
                      label={adminT(`memberFilters.${filter.value}`)}
                      membersHref={membersHref}
                      view={view}
                    />
                  ))}
              </div>
            </details>
          </div>
          <div className="hidden flex-wrap gap-1 sm:flex">
            {statusFilters.map((filter) => (
              <MemberStatusFilterLink
                count={filterCount(model, filter.value)}
                ensembleFilter={ensembleFilter}
                filter={filter.value}
                isActive={statusFilter === filter.value}
                key={filter.value}
                label={adminT(`memberFilters.${filter.value}`)}
                membersHref={membersHref}
                view={view}
              />
            ))}
          </div>
        </nav>
      </WorkspaceToolbar>

      <MobileDisclosure label={adminT("viewAndEnsemble")} alwaysOpen={ensembleFilter !== "all" || view !== "ensemble_voice_group"}>
        <WorkspaceToolbar>
          <div className="grid w-full grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(16rem,auto)] lg:items-end">
            <nav aria-label={adminT("memberDirectory.viewLabel")}>
              <p className="mb-2 text-xs font-bold uppercase tracking-wide text-[var(--workspace-text-muted)]">
                {adminT("memberDirectory.viewLabel")}
              </p>
              <div className="flex gap-1">
                {(["ensemble_voice_group", "all"] as const).map(
                  (candidate) => (
                    <Link
                      aria-current={view === candidate ? "page" : undefined}
                      className={`inline-flex min-h-11 items-center rounded-lg border px-2 py-2 text-sm font-semibold sm:px-4 ${
                        view === candidate
                          ? "border-[var(--workspace-border-strong)] bg-[var(--workspace-surface-muted)] text-[var(--workspace-text)]"
                          : "border-[var(--workspace-border)] bg-[var(--workspace-surface)] text-[var(--workspace-text-muted)]"
                      }`}
                      href={memberDirectoryHref(membersHref, {
                        ensembleFilter,
                        statusFilter,
                        view: candidate,
                      })}
                      key={candidate}
                    >
                      {adminT(`memberDirectory.views.${candidate}`)}
                    </Link>
                  ),
                )}
              </div>
            </nav>
            <form className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)] items-end gap-2" method="get">
              {statusFilter !== "all" ? (
                <input name="status" type="hidden" value={statusFilter} />
              ) : null}
              <input name="view" type="hidden" value={view} />
              <label className="grid min-w-0 gap-2 text-sm font-semibold text-[var(--workspace-text)]">
                {adminT("memberDirectory.ensembleFilter")}
                <select
                  className="min-h-11 min-w-0 w-full rounded-lg border border-[var(--workspace-border-strong)] bg-[var(--workspace-surface)] px-3 py-2"
                  defaultValue={ensembleFilter}
                  name="ensemble"
                >
                  <option value="all">
                    {adminT("memberDirectory.allEnsembles")}
                  </option>
                  {model.ensembles.map((ensemble) => (
                    <option key={ensemble.id} value={ensemble.id}>
                      {ensemble.name}
                    </option>
                  ))}
                  <option value="none">
                    {adminT("memberDirectory.noEnsemble")}
                  </option>
                </select>
              </label>
              <button
                className="min-h-11 rounded-lg border border-[var(--workspace-border-strong)] bg-[var(--workspace-surface)] px-1 py-2 text-sm font-semibold text-[var(--workspace-text)] sm:px-4"
                type="submit"
              >
                {adminT("memberDirectory.applyFilter")}
              </button>
            </form>
          </div>
        </WorkspaceToolbar>
      </MobileDisclosure>
      {projection.organizationMembers.length > 0 ? (
        <MemberDirectoryResults
          {...memberCardContext}
          projection={projection}
        />
      ) : (statusFilter === "all" || statusFilter === "invitations") &&
        model.invitations.length > 0 ? null : (
        <WorkspaceEmptyState icon="users">
          {adminT("noMembersMatchFilter")}
        </WorkspaceEmptyState>
      )}

      {(statusFilter === "all" || statusFilter === "invitations") &&
      model.invitations.length > 0 ? (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-[var(--workspace-text)]">
            {adminT("memberOnboarding.unlinkedTitle")}
          </h2>
          <div className="divide-y divide-[var(--workspace-border)] overflow-hidden rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)]">
            {model.invitations.map((invitation) => (
              <AdminInvitationCard
                canManageAdminAuthority={
                  model.actor.role === "owner" ||
                  model.adminsCanManageAdmins
                }
                invitation={invitation}
                key={invitation.id}
              />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}

type MemberCardContext = Readonly<{
  actor: AdminMemberDirectoryModel["actor"];
  adminT: Awaited<ReturnType<typeof getTranslations<"admin">>>;
  canManageAdminAuthority: boolean;
  commonT: Awaited<ReturnType<typeof getTranslations<"common">>>;
  dashboardT: Awaited<ReturnType<typeof getTranslations<"dashboard">>>;
  ensembles: AdminMemberDirectoryModel["ensembles"];
  locale: string;
}>;

function MemberDirectoryResults({
  projection,
  ...cardContext
}: MemberCardContext & {
  projection: AdminMemberDirectoryProjection;
}) {
  const { adminT } = cardContext;

  if (projection.view === "all") {
    return (
      <section className="space-y-3">
        <div>
          <h2 className="text-lg font-semibold text-[var(--workspace-text)]">
            {adminT("memberDirectory.organizationMembersCount", {
              count: projection.organizationMembers.length,
            })}
          </h2>
        </div>
        <MemberCards
          {...cardContext}
          members={projection.organizationMembers}
        />
      </section>
    );
  }

  return (
    <section className="space-y-5">
      <div>
        <h2 className="text-lg font-semibold text-[var(--workspace-text)]">
          {adminT("memberDirectory.ensembleParticipantsCount", {
            count: projection.participantOccurrences,
          })}
        </h2>
        <p className="mt-1 text-sm text-[var(--workspace-text-muted)]">
          {adminT("memberDirectory.participationExplanation")}
        </p>
      </div>

      {projection.ensembleGroups.map((group) => (
        <section className="space-y-3" key={group.ensembleId}>
          <h3 className="text-base font-bold text-[var(--workspace-text)]">
            {group.ensembleName}
            <span className="ml-2 text-sm font-medium text-[var(--workspace-text-muted)]">
              {adminT("memberDirectory.participantCount", {
                count: group.members.length,
              })}
            </span>
          </h3>
          {projection.view === "ensemble_voice_group" ? (
            <div className="space-y-4 border-l-2 border-[var(--workspace-border)] pl-3 sm:pl-4">
              {group.voiceGroups.map((voiceGroup) => (
                <section className="space-y-2" key={voiceGroup.id ?? "none"}>
                  <h4 className="text-sm font-bold text-[var(--workspace-text-muted)]">
                    {voiceGroup.name ?? adminT("memberDirectory.noVoiceGroup")}
                    <span className="ml-2 font-medium">
                      ({voiceGroup.members.length})
                    </span>
                  </h4>
                  <MemberCards
                    {...cardContext}
                    members={voiceGroup.members}
                  />
                </section>
              ))}
            </div>
          ) : (
            <MemberCards {...cardContext} members={group.members} />
          )}
        </section>
      ))}

      {projection.governanceOnly.length > 0 ? (
        <section className="space-y-3">
          <h3 className="text-base font-bold text-[var(--workspace-text)]">
            {adminT("memberDirectory.governanceOnly")}
            <span className="ml-2 text-sm font-medium text-[var(--workspace-text-muted)]">
              ({projection.governanceOnly.length})
            </span>
          </h3>
          <MemberCards
            {...cardContext}
            members={projection.governanceOnly}
          />
        </section>
      ) : null}
    </section>
  );
}

function MemberCards({
  members,
  ...cardContext
}: MemberCardContext & {
  members: readonly AdminMemberDirectoryMember[];
}) {
  return (
    <div className="divide-y divide-[var(--workspace-border)] overflow-hidden rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)]">
      {members.map((member) => (
        <ReadOnlyMemberCard
          {...cardContext}
          key={member.id}
          member={member}
        />
      ))}
    </div>
  );
}

function ReadOnlyMemberCard({
  actor,
  adminT,
  canManageAdminAuthority,
  commonT,
  dashboardT,
  ensembles,
  locale,
  member,
}: MemberCardContext & {
  member: AdminMemberDirectoryMember;
}) {
  const activityType = member.activity?.lastActivityType;
  const activityLabelKey = activityType && knownActivityTypes.has(activityType)
    ? activityType
    : "other";

  return (
    <article>
      <details className="group">
        <summary className="cursor-pointer list-none px-3 py-2.5 hover:bg-[var(--workspace-surface-muted)] sm:px-4 [&::-webkit-details-marker]:hidden">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 sm:grid sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-3">
            <div className="contents sm:block sm:min-w-0">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <h3 className="font-semibold text-[var(--workspace-text)] [overflow-wrap:anywhere] sm:truncate">
                  {member.displayName || dashboardT("unnamedMember")}
                </h3>
                {/* Only the roles that change what a person can do are badged;
                    a badge on every ordinary member is noise. */}
                {member.role === "admin" || member.role === "owner" ? (
                  <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
                    {adminT(`memberRoles.roles.${member.role}`)}
                  </span>
                ) : member.role === "guest" ? (
                  <span className="rounded bg-teal-50 px-2 py-0.5 text-xs font-semibold text-teal-800">
                    {adminT("memberRoles.roles.guest")}
                  </span>
                ) : null}
                {member.userId === actor.userId ? (
                  <span className="rounded bg-[var(--workspace-accent-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--workspace-accent-text)]">
                    {adminT("memberDirectory.you")}
                  </span>
                ) : null}
              </div>
              <p className="flex min-w-0 flex-wrap gap-x-3 gap-y-0.5 text-sm text-[var(--workspace-text-muted)] max-sm:order-last max-sm:basis-full sm:mt-1">
                {member.activity?.lastMeaningfulAt ? (
                  <span>
                    {adminT("lastMeaningfulUse")}:{" "}
                    <time dateTime={member.activity.lastMeaningfulAt}>
                      {formatCompactDate(member.activity.lastMeaningfulAt, locale)}
                    </time>
                    {" · "}
                    {adminT(`engagement.activityLabels.${activityLabelKey}`)}
                  </span>
                ) : (
                  <span>{adminT("noMeaningfulActivityYet")}</span>
                )}
                <span className="[overflow-wrap:anywhere]">
                  {adminT("memberOnboarding.ensemblesLabel")}: {formatAssignments(
                    getMemberDirectoryDisplayAssignments(member),
                    adminT("memberOnboarding.noEnsembleAssignments"),
                  )}
                </span>
              </p>
            </div>
            <div className="flex items-center gap-1 max-sm:ml-auto sm:gap-2">
              <MemberStateChip adminT={adminT} state={member.state} />
              <span className="inline-flex min-h-7 items-center text-xs font-semibold text-[var(--workspace-accent-text)] sm:gap-1">
                <span className="max-sm:sr-only">{adminT("more")}</span>
                <WorkspaceIcon
                  className="size-3.5 transition-transform group-open:rotate-180"
                  name="chevronDown"
                />
              </span>
            </div>
          </div>
        </summary>

        <div className="space-y-4 [overflow-wrap:anywhere] border-t border-[var(--workspace-border)] bg-[var(--workspace-surface-muted)] p-3 sm:p-4">
          <section>
            <h4 className="text-sm font-bold text-[var(--workspace-text)]">
              {adminT("accountMetadata")}
            </h4>
            <dl className="mt-2 grid gap-x-5 gap-y-1 text-sm text-[var(--workspace-text-muted)] sm:grid-cols-2">
              <MemberDate
                label={adminT("joined")}
                locale={locale}
                value={member.createdAt}
              />
              {member.email ? (
                <div className="flex flex-wrap gap-x-2">
                  <dt className="font-semibold text-slate-600">
                    {commonT("email")}
                  </dt>
                  <dd>{member.email}</dd>
                </div>
              ) : null}
              <MemberDate
                label={adminT("approved")}
                locale={locale}
                value={member.approvedAt}
              />
              <MemberDate
                label={adminT("deactivated")}
                locale={locale}
                value={member.deactivatedAt}
              />
              <MemberDate
                label={adminT("rejected")}
                locale={locale}
                value={member.rejectedAt}
              />
            </dl>
          </section>

          <AdminMemberControls
            actor={actor}
            canManageAdminAuthority={canManageAdminAuthority}
            member={member}
            ensembles={ensembles}
          />
        </div>
      </details>
    </article>
  );
}

function formatAssignments(
  assignments: AdminMemberDirectoryMember["ensembleAssignments"],
  emptyLabel: string,
) {
  if (assignments.length === 0) return emptyLabel;
  return assignments.map((assignment) =>
    assignment.voiceGroupName
      ? `${assignment.ensembleName} (${assignment.voiceGroupName})`
      : assignment.ensembleName,
  ).join(", ");
}

function MemberStateChip({
  adminT,
  state,
}: {
  adminT: Awaited<ReturnType<typeof getTranslations<"admin">>>;
  state: AdminMemberDirectoryMember["state"];
}) {
  const tone =
    state === "active" || state === "guest"
      ? "success" as const
      : state === "inactive" || state === "setup_required"
        ? "neutral" as const
        : state === "rejected" ||
            state === "blocked" ||
            state === "guest_expired" ||
            state === "invitation_failed"
          ? "danger" as const
          : "warning" as const;

  return (
    <WorkspaceStatusChip tone={tone}>
      {adminT(`memberOnboarding.states.${state}`)}
    </WorkspaceStatusChip>
  );
}

function MemberDate({
  label,
  locale,
  value,
}: {
  label: ReactNode;
  locale: string;
  value: string | null;
}) {
  if (!value) {
    return null;
  }

  return (
    <div className="flex flex-wrap gap-x-2">
      <dt className="font-semibold text-slate-600">{label}</dt>
      <dd>
        <time dateTime={value}>{formatDateTime(value, locale)}</time>
      </dd>
    </div>
  );
}

function memberMatchesFilter(
  member: AdminMemberDirectoryMember,
  filter: AdminMemberStatusFilter,
) {
  if (filter === "all") {
    return member.status !== "rejected" && member.status !== "blocked";
  }
  if (filter === "active") {
    return member.status === "active" && member.role !== "guest";
  }
  if (filter === "guests") {
    return member.role === "guest";
  }
  if (filter === "pending") {
    return member.status === "pending";
  }
  if (filter === "invitations") {
    return ["invited", "invitation_expired", "invitation_failed", "setup_required"]
      .includes(member.state);
  }
  if (filter === "denied") {
    return member.status === "rejected" || member.status === "blocked";
  }
  return member.status === "inactive";
}

function filterCount(
  model: AdminMemberDirectoryModel,
  filter: AdminMemberStatusFilter,
) {
  return filter === "all" ? model.counts.all : model.counts[filter];
}

/** Day-month-year, matching the compact form used in the member summary line. */
function formatCompactDate(value: string, locale: string) {
  return new Intl.DateTimeFormat(locale === "de" ? "de-DE" : "en-GB", {
    timeZone: "Europe/Berlin",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(value));
}

function MemberStatusFilterLink({
  count,
  ensembleFilter,
  filter,
  isActive,
  label,
  membersHref,
  view,
}: {
  count: number;
  ensembleFilter: AdminMemberDirectoryEnsembleFilter;
  filter: AdminMemberStatusFilter;
  isActive: boolean;
  label: string;
  membersHref: string;
  view: AdminMemberDirectoryView;
}) {
  return (
    <Link
      aria-current={isActive ? "page" : undefined}
      className={`inline-flex min-h-11 items-center rounded-lg border px-3 py-2 text-sm font-semibold sm:px-4 ${
        isActive
          ? "border-[var(--workspace-border-strong)] bg-[var(--workspace-surface-muted)] text-[var(--workspace-text)]"
          : "border-[var(--workspace-border)] bg-[var(--workspace-surface)] text-[var(--workspace-text-muted)]"
      }`}
      href={memberDirectoryHref(membersHref, {
        ensembleFilter,
        statusFilter: filter,
        view,
      })}
    >
      {label} ({count})
    </Link>
  );
}

function memberDirectoryHref(
  membersHref: string,
  {
    ensembleFilter,
    statusFilter,
    view,
  }: {
    ensembleFilter: AdminMemberDirectoryEnsembleFilter;
    statusFilter: AdminMemberStatusFilter;
    view: AdminMemberDirectoryView;
  },
) {
  const searchParams = new URLSearchParams();
  if (statusFilter !== "all") searchParams.set("status", statusFilter);
  searchParams.set("view", view);
  if (ensembleFilter !== "all") {
    searchParams.set("ensemble", ensembleFilter);
  }
  const query = searchParams.toString();
  return query ? `${membersHref}?${query}` : membersHref;
}

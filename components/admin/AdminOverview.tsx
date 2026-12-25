import Link from "next/link";
import { getTranslations } from "next-intl/server";
import {
  WorkspacePageHeader,
  WorkspaceStat,
} from "@/components/workspace/Workspace";
import { WorkspaceIcon } from "@/components/workspace/WorkspaceIcon";
import type { AdminOverviewModel } from "@/lib/admin/overview";
import { buildOrganizationScopedPath } from "@/lib/access/organization-route";
import { buildEnsembleAdminRehearsalsPath } from "@/lib/access/ensemble-route";

export async function AdminOverview({
  model,
}: {
  model: AdminOverviewModel;
}) {
  const [t, nav] = await Promise.all([
    getTranslations("admin"),
    getTranslations("navigation"),
  ]);
  const adminPath = (...segments: string[]) =>
    buildOrganizationScopedPath(model.organizationId, ["admin", ...segments]);
  const summaryCards = [
    {
      description: t("overviewSummary.memberCountLabel", {
        count: model.counts.members,
      }),
      href: buildOrganizationScopedPath(model.organizationId, [
        "admin",
        "members",
      ]),
      secondary: t("overviewSummary.pendingApprovals", {
        count: model.counts.pendingMembers,
      }),
      title: t("members"),
      value: model.counts.members,
    },
    {
      description: t("overviewSummary.pieceCountLabel", {
        count: model.counts.pieces,
      }),
      href: buildOrganizationScopedPath(model.organizationId, ["admin", "pieces"]),
      title: t("repertoire"),
      value: model.counts.pieces,
    },
    {
      description: t("overviewSummary.activeAssignmentCountLabel", {
        count: model.counts.activeAssignments,
      }),
      href: buildOrganizationScopedPath(model.organizationId, ["admin", "practice"]),
      title: nav("practice"),
      value: model.counts.activeAssignments,
    },
    {
      description: t("overviewSummary.rehearsalCountLabel", {
        count: model.counts.rehearsals,
      }),
      href: model.primaryEnsembleId
        ? buildEnsembleAdminRehearsalsPath(
            model.organizationId,
            model.primaryEnsembleId,
          )
        : undefined,
      title: nav("rehearsals"),
      value: model.counts.rehearsals,
    },
    {
      description: t("overviewSummary.calendarEventCountLabel", {
        count: model.counts.calendarEvents,
      }),
      href: buildOrganizationScopedPath(model.organizationId, [
        "admin",
        "calendar",
      ]),
      title: nav("calendar"),
      value: model.counts.calendarEvents,
    },
    {
      description: t("overviewSummary.projectCountLabel", {
        count: model.counts.projects,
      }),
      href: buildOrganizationScopedPath(model.organizationId, [
        "admin",
        "concerts",
      ]),
      title: nav("concerts"),
      value: model.counts.projects,
    },
  ];

  return (
    <div className="space-y-6">
      <WorkspacePageHeader
        description={t("description")}
        title={t("title")}
      />
      <section className="space-y-3">
        <h2 className="font-semibold text-slate-950">
          {t("overviewSummary.title")}
        </h2>
        <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
          {summaryCards.map((card) => (
            <AdminSummaryCard {...card} key={card.title} />
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="font-semibold text-slate-950">{t("commonWorkflows")}</h2>
        <div className="grid gap-3 md:grid-cols-3">
          <WorkflowGroup
            description={t("repertoireWorkflow")}
            links={[
              { href: adminPath("pieces", "new"), label: t("createPieceLink") },
              { href: adminPath("pieces"), label: t("manageFiles") },
            ]}
            title={t("repertoire")}
          />
          <WorkflowGroup
            description={t("practiceWorkflow")}
            links={[
              { href: adminPath("practice", "new"), label: t("assignPractice") },
              { href: adminPath("practice"), label: t("reviewAssignments") },
            ]}
            title={nav("practice")}
          />
          <WorkflowGroup
            description={t("choirWorkflow")}
            links={[
              {
                href: adminPath("learning", "new"),
                label: t("addLearningResource"),
              },
              ...(model.primaryEnsembleId
                ? [{
                    href: buildEnsembleAdminRehearsalsPath(
                      model.organizationId,
                      model.primaryEnsembleId,
                    ),
                    label: t("planRehearsal"),
                  }]
                : []),
              {
                href: adminPath("calendar", "batch"),
                label: t("createSeveralDates"),
              },
              { href: adminPath("calendar", "new"), label: t("addCalendarEvent") },
              {
                href: adminPath("calendar", "retention"),
                label: t("calendarRetention.nav"),
              },
              { href: adminPath("members"), label: t("assignVoices") },
            ]}
            title={t("choir")}
          />
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="font-semibold text-slate-950">
          {t("engagement.title")}
        </h2>
        <div className="grid gap-5 rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface-muted)] p-4 sm:grid-cols-2">
          <WorkspaceStat
            label={t("engagement.activeThisWeek")}
            value={t("engagement.activeMemberCount", {
              active: model.engagement.activeThisWeek,
              total: model.engagement.activeMemberCount,
            })}
          />
          <WorkspaceStat
            label={t("engagement.activeThisMonth")}
            value={t("engagement.activeMemberCount", {
              active: model.engagement.activeThisMonth,
              total: model.engagement.activeMemberCount,
            })}
          />
        </div>
      </section>

      <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-4 shadow-[var(--workspace-shadow)] sm:p-5">
        <div>
          <h2 className="font-semibold text-[var(--workspace-text)]">
            {t("plugins.title")}
          </h2>
          <p className="mt-1 text-sm text-[var(--workspace-text-muted)]">
            {t("plugins.description")}
          </p>
        </div>
        <Link
          className="inline-flex min-h-11 items-center rounded-lg border border-[var(--workspace-border)] px-4 py-2 text-sm font-semibold text-[var(--workspace-text)] hover:bg-[var(--workspace-surface-muted)]"
          href={adminPath("downloads")}
        >
          {t("plugins.open")}
        </Link>
      </section>
    </div>
  );
}

/**
 * One themed group of shortcuts into the administration tasks that follow from
 * each other, so the overview answers "what do I do next" as well as "how many".
 */
function WorkflowGroup({
  description,
  links,
  title,
}: {
  description: string;
  links: ReadonlyArray<{ href: string; label: string }>;
  title: string;
}) {
  return (
    <section className="rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-4 shadow-[var(--workspace-shadow)]">
      <h3 className="font-semibold text-slate-950">{title}</h3>
      <p className="mt-1 min-h-10 text-sm leading-5 text-slate-600">
        {description}
      </p>
      <div className="mt-4 divide-y divide-[var(--workspace-border)] border-y border-[var(--workspace-border)]">
        {links.map((link) => (
          <Link
            className="block min-h-11 px-3 py-2 text-sm font-semibold text-slate-800 hover:bg-[var(--workspace-surface-muted)]"
            href={link.href}
            key={link.href}
          >
            {link.label}
          </Link>
        ))}
      </div>
    </section>
  );
}

function AdminSummaryCard({
  description,
  href,
  secondary,
  title,
  value,
}: {
  description: string;
  href?: string;
  secondary?: string;
  title: string;
  value: number;
}) {
  const content = (
    <>
      <div className="flex items-center justify-between gap-1 sm:gap-3">
        <h3 className="[overflow-wrap:anywhere] text-sm font-semibold text-[var(--workspace-text)]">
          {title}
        </h3>
        {href ? (
          <WorkspaceIcon
            className="size-4 shrink-0 text-[var(--workspace-text-muted)] transition-transform group-hover:translate-x-0.5"
            name="chevronRight"
          />
        ) : null}
      </div>
      <div className="mt-1 flex min-w-0 items-baseline gap-1 sm:mt-3 sm:gap-2">
        <span className="text-2xl font-bold tabular-nums text-[var(--workspace-text)]">
          {value}
        </span>
        <span className="min-w-0 text-xs font-medium [overflow-wrap:anywhere] text-[var(--workspace-text-muted)]">
          {description}
        </span>
      </div>
      {secondary ? (
        <p className="mt-1 text-xs font-semibold text-[var(--workspace-warning)]">
          {secondary}
        </p>
      ) : null}
    </>
  );
  const className =
    "min-w-0 rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-2.5 shadow-[var(--workspace-shadow)] sm:p-4";

  return href ? (
    <Link
      className={`group ${className} outline-none hover:border-[var(--workspace-border-strong)] hover:bg-[var(--workspace-surface-muted)] focus-visible:ring-2 focus-visible:ring-[var(--workspace-focus)] focus-visible:ring-offset-2`}
      href={href}
    >
      {content}
    </Link>
  ) : (
    <article className={className}>{content}</article>
  );
}

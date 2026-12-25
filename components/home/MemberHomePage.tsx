import type { ReactNode } from "react";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { HomeDateBlock } from "@/components/home/HomeDateBlock";
import { HomeEmptyState } from "@/components/home/HomeEmptyState";
import { PieceAvailability } from "@/components/home/PieceAvailability";
import { WorkspaceIcon, type WorkspaceIconName } from "@/components/workspace/WorkspaceIcon";
import {
  memberHomeCompactDate,
  memberHomeFullDate,
  memberHomeShortDate,
  memberHomeTimeRange,
} from "@/lib/member-home-format";
import {
  memberHomeLastRehearsalSections,
  type MemberHomeViewModel,
} from "@/lib/member-home-view-model-core";
import type { OrganizationBranding } from "@/lib/organization/types";

export type MemberHomeNavigation = Readonly<{
  pieceHref?: ((pieceSlug: string) => string) | null;
  piecesHref: string | null;
  practiceHref: string | null;
  profileHref?: string | null;
  resourceLinksEnabled: boolean;
}>;

export const READ_ONLY_MEMBER_HOME_NAVIGATION: MemberHomeNavigation = {
  piecesHref: null,
  practiceHref: null,
  resourceLinksEnabled: false,
};

export async function MemberHomePage({
  model,
  navigation = READ_ONLY_MEMBER_HOME_NAVIGATION,
  organization,
}: {
  model: MemberHomeViewModel;
  navigation?: MemberHomeNavigation;
  organization: OrganizationBranding;
}) {
  const [t, locale] = await Promise.all([
    getTranslations("memberHome"),
    getLocale(),
  ]);
  const voiceGroupName = model.user.voiceGroupName;
  const availabilityLabels = {
    sheetMusic: t("availability.sheetMusicShort"),
    musicXml: t("availability.musicXmlShort"),
    playback: t("availability.playbackShort"),
    practiceTask: t("availability.practiceTaskShort"),
    notes: t("availability.notesShort"),
  };

  return (
    <div
      className="text-[var(--workspace-ink)]"
    >
      <header className="rounded-2xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-4 sm:p-6">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-[var(--workspace-accent-text)]">
            {organization.name} {t("workspace.eyebrow")}
          </p>
          <h1 className="mt-2 text-2xl font-bold tracking-[-0.025em] sm:text-3xl">
            {t("welcomeBack", { name: model.user.displayName ?? t("memberFallback") })}
          </h1>
        </div>

        <div className="mt-5 grid divide-y divide-[var(--workspace-border)] border-y border-[var(--workspace-border)] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          <WorkspaceSummaryCell
            label={t("nextUp")}
            value={
              !model.enabledFeatures.rehearsals
                ? t("empty.guestRehearsals")
                : model.nextRehearsal
                ? t("rehearsalTitle", {
                    type: t(`rehearsalTypes.${model.nextRehearsal.type}`),
                  })
                : t("empty.noUpcomingRehearsal")
            }
            meta={
              model.enabledFeatures.rehearsals && model.nextRehearsal
                ? memberHomeCompactDate(model.nextRehearsal.startsAt, locale)
                : null
            }
          />
          <WorkspaceSummaryCell
            label={t("practice")}
            value={
              model.openPracticeItemCount === 0
                ? t("workspace.upToDate")
                : t("workspace.taskCount", { count: model.openPracticeItemCount })
            }
            meta={voiceGroupName}
          />
          <WorkspaceSummaryCell
            label={t("recent")}
            value={model.recentItem?.title ?? t("empty.noRecentItem")}
            meta={
              model.recentItem
                ? t("recentlyOpened", {
                    date: memberHomeShortDate(model.recentItem.lastOpenedAt, locale),
                  })
                : null
            }
          />
        </div>
      </header>

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-12">
        <WorkspaceModule
          className="lg:col-span-8"
          highlighted={Boolean(model.primaryPractice)}
          icon="headphones"
          id="workspace-continue"
          title={t("continuePractice")}
        >
          {model.primaryPractice ? (
            <div className="grid gap-5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
              <div>
                <p className="[overflow-wrap:anywhere] text-2xl font-bold tracking-[-0.02em]">{model.primaryPractice.title}</p>
                <p className="mt-2 line-clamp-2 text-sm leading-6 text-[var(--workspace-muted)]">
                  {model.primaryPractice.supportingText ??
                    (model.primaryPractice.lastOpenedAt
                      ? t("recentlyOpened", {
                          date: memberHomeShortDate(model.primaryPractice.lastOpenedAt, locale),
                        })
                      : t("primaryPracticeDefault"))}
                </p>
              </div>
              {navigation.resourceLinksEnabled ? (
                <Link
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-[var(--workspace-accent)] px-4 py-2 text-sm font-semibold text-[var(--workspace-on-accent)] outline-none hover:bg-[var(--workspace-accent-hover)] motion-safe:transition motion-safe:duration-150 motion-safe:active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-[var(--workspace-focus)] focus-visible:ring-offset-2"
                  href={model.primaryPractice.href}
                >
                  {t("openPractice")}
                  <WorkspaceIcon className="size-4" name="arrowRight" />
                </Link>
              ) : null}
            </div>
          ) : (
            <HomeEmptyState
              actionLabel={t("openPractice")}
              href={navigation.practiceHref ?? undefined}
              text={t("workspace.noAssignedTasks")}
            />
          )}
        </WorkspaceModule>

        <WorkspaceNextRehearsal
          locale={locale}
          model={model}
          resourceLinksEnabled={navigation.resourceLinksEnabled}
        />

        <WorkspaceLastRehearsal
          locale={locale}
          model={model}
          resourceLinksEnabled={navigation.resourceLinksEnabled}
        />

        <WorkspaceModule
          actionHref={navigation.piecesHref ?? undefined}
          actionLabel={t("viewAllPieces")}
          className="lg:col-span-12"
          icon="music"
          id="workspace-pieces"
          title={t("currentPieces")}
        >
          {model.currentPieces.length > 0 ? (
            <div className="overflow-hidden rounded-xl border border-[var(--workspace-border)]/65">
              <ul className="divide-y divide-[var(--workspace-border)]/65">
                {model.currentPieces.map((piece) => {
                  const pieceHref = navigation.pieceHref?.(piece.slug) ??
                    (navigation.resourceLinksEnabled ? piece.href : null);

                  return <li key={piece.id}>
                    <OptionalHomeLink
                      className="group grid min-h-20 gap-3 px-3 py-3 outline-none hover:bg-[var(--workspace-surface-muted)] motion-safe:transition-colors motion-safe:duration-150 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--workspace-focus)] sm:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:grid-cols-[minmax(0,1.4fr)_minmax(0,0.9fr)_minmax(0,1.35fr)_minmax(0,1fr)] sm:items-center"
                      href={pieceHref}
                    >
                      <span className="min-w-0">
                        <span className="block [overflow-wrap:anywhere] font-semibold">{piece.title}</span>
                        <span className="mt-0.5 block truncate text-xs text-[var(--workspace-muted)]">
                          {piece.composer ?? piece.category}
                        </span>
                      </span>
                      <span className="truncate text-xs text-[var(--workspace-muted)]">
                        {piece.projectTitles[0] ?? t("currentPieces")}
                      </span>
                      <PieceAvailability availability={piece.availability} labels={availabilityLabels} />
                      <span className="flex items-center justify-between gap-3 text-xs text-[var(--workspace-muted)] sm:col-end-[-1] sm:justify-end">
                        {piece.lastOpenedAt ? (
                          <span>{t("workspace.lastOpened", { date: memberHomeShortDate(piece.lastOpenedAt, locale) })}</span>
                        ) : null}
                        {pieceHref ? (
                          <WorkspaceIcon className="size-4 ml-auto shrink-0 motion-safe:transition-transform motion-safe:group-hover:translate-x-1" name="chevronRight" />
                        ) : null}
                      </span>
                    </OptionalHomeLink>
                  </li>;
                })}
              </ul>
            </div>
          ) : (
            <HomeEmptyState actionLabel={t("viewAllPieces")} href={navigation.piecesHref ?? undefined} text={t("empty.noCurrentPieces")} />
          )}
        </WorkspaceModule>

        {model.nextConcert && model.enabledFeatures.concerts ? (
          <WorkspaceModule className="lg:col-span-4" icon="users" id="workspace-concert" title={t("nextConcert")}>
            <p className="text-lg font-bold">{model.nextConcert.title}</p>
            <p className="mt-2 text-sm text-[var(--workspace-muted)]">
              {memberHomeFullDate(model.nextConcert.startsAt, locale)}
            </p>
            {model.nextConcert.location ? <p className="mt-1 text-sm text-[var(--workspace-muted)]">{model.nextConcert.location}</p> : null}
            {navigation.resourceLinksEnabled ? (
              <Link className="mt-4 inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-[var(--workspace-accent-text)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--workspace-accent)]" href={model.nextConcert.href}>
                {t("details")}
                <WorkspaceIcon className="size-4" name="arrowRight" />
              </Link>
            ) : null}
          </WorkspaceModule>
        ) : null}

        <WorkspaceVoiceGroup
          className={model.nextConcert && model.enabledFeatures.concerts ? "lg:col-span-8" : "lg:col-span-12"}
          model={model}
          profileHref={navigation.profileHref}
          voiceGroupName={voiceGroupName}
        />
      </div>
    </div>
  );
}

async function WorkspaceNextRehearsal({
  locale,
  model,
  resourceLinksEnabled,
}: {
  locale: string;
  model: MemberHomeViewModel;
  resourceLinksEnabled: boolean;
}) {
  const [t, audience] = await Promise.all([
    getTranslations("memberHome"),
    getTranslations("voiceGroups.audience"),
  ]);
  const rehearsal = model.enabledFeatures.rehearsals ? model.nextRehearsal : null;

  return (
    <WorkspaceModule className="lg:col-span-4" icon="calendar" id="workspace-next" title={t("nextRehearsal")}>
      {rehearsal ? (
        <>
          <div className="flex items-start gap-4">
            <HomeDateBlock locale={locale} startsAt={rehearsal.startsAt} />
            <div className="min-w-0">
              <p className="font-bold">
                {t("rehearsalTitle", { type: t(`rehearsalTypes.${rehearsal.type}`) })}
              </p>
              <p className="mt-2 flex items-center gap-2 text-sm text-[var(--workspace-muted)]">
                <WorkspaceIcon className="size-4" name="clock" />
                {memberHomeTimeRange(rehearsal.startsAt, rehearsal.endsAt, locale)}
              </p>
              {rehearsal.location ? (
                <p className="mt-1 flex items-start gap-2 text-sm text-[var(--workspace-muted)]">
                  <WorkspaceIcon className="mt-0.5 size-4" name="mapPin" />
                  <span className="line-clamp-2">{rehearsal.location}</span>
                </p>
              ) : null}
              {rehearsal.audienceNames.length > 0 ? (
                <p className="mt-1 text-xs font-semibold text-[var(--workspace-accent)]">
                  {audience("selectedFor", { groups: rehearsal.audienceNames.join(", ") })}
                </p>
              ) : null}
            </div>
          </div>
          {rehearsal.preparationText ? (
            <p className="mt-4 line-clamp-2 border-t border-[var(--workspace-border)] pt-3 text-sm leading-6 text-[var(--workspace-muted)]">
              {rehearsal.preparationText}
            </p>
          ) : null}
          {resourceLinksEnabled ? (
            <Link className="mt-4 inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-[var(--workspace-accent-text)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--workspace-accent)]" href={rehearsal.href}>
              {t("details")}
              <WorkspaceIcon className="size-4" name="arrowRight" />
            </Link>
          ) : null}
        </>
      ) : (
        <HomeEmptyState text={t(model.enabledFeatures.rehearsals
          ? "empty.noUpcomingRehearsal"
          : "empty.guestRehearsals")} />
      )}
    </WorkspaceModule>
  );
}

async function WorkspaceLastRehearsal({
  locale,
  model,
  resourceLinksEnabled,
}: {
  locale: string;
  model: MemberHomeViewModel;
  resourceLinksEnabled: boolean;
}) {
  const t = await getTranslations("memberHome");
  const rehearsal = model.enabledFeatures.rehearsals ? model.lastRehearsal : null;
  const sections = memberHomeLastRehearsalSections(rehearsal);
  const hasRightColumn = sections.summary || sections.practiceForNextTime;
  const hasMainContent = sections.workedOn || hasRightColumn;

  return (
    <WorkspaceModule
      actionHref={
        resourceLinksEnabled && rehearsal
          ? rehearsal.href
          : undefined
      }
      actionLabel={rehearsal ? t("viewFullNotes") : undefined}
      className="lg:col-span-12"
      icon="clock"
      id="workspace-last"
      title={t("lastRehearsal")}
    >
      {rehearsal ? (
        <div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <p className="font-bold">
              {t("rehearsalTitle", { type: t(`rehearsalTypes.${rehearsal.type}`) })}
            </p>
            <span className="text-xs text-[var(--workspace-muted)]">
              {memberHomeFullDate(rehearsal.startsAt, locale)}
            </span>
          </div>

          {hasMainContent ? (
            <div className="mt-5 grid min-w-0 grid-cols-1 gap-5 lg:grid-cols-2">
              {sections.workedOn ? (
                <div className="min-w-0">
                  <h3 className="text-xs font-bold uppercase tracking-[0.12em] text-[var(--workspace-muted)]">
                    {t("workedOn")}
                  </h3>
                  {rehearsal.workedPieces.length > 0 ? (
                    <div className="mt-2 overflow-hidden rounded-lg border border-[var(--workspace-border)]">
                      <ul className="divide-y divide-[var(--workspace-border)]">
                        {rehearsal.workedPieces.map((piece) => (
                          <li key={piece.slug}>
                            <OptionalHomeLink
                              className="flex min-h-11 items-center justify-between gap-3 px-3 py-2 text-sm font-semibold outline-none hover:bg-[var(--workspace-surface-muted)] motion-safe:transition-colors motion-safe:duration-150 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--workspace-focus)]"
                              href={
                                resourceLinksEnabled
                                  ? piece.href
                                  : null
                              }
                            >
                              <span className="min-w-0 truncate">{piece.title}</span>
                              {resourceLinksEnabled ? (
                                <WorkspaceIcon className="size-4 shrink-0 text-[var(--workspace-muted)]" name="chevronRight" />
                              ) : null}
                            </OptionalHomeLink>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {hasRightColumn ? (
                <div className="min-w-0 space-y-5 lg:col-start-2">
                  {sections.summary ? (
                    <div>
                      <h3 className="text-xs font-bold uppercase tracking-[0.12em] text-[var(--workspace-muted)]">
                        {t("summary")}
                      </h3>
                      <p className="mt-2 line-clamp-3 text-sm leading-6 text-[var(--workspace-muted)]">
                        {rehearsal.archiveSummary}
                      </p>
                    </div>
                  ) : null}

                  {sections.practiceForNextTime ? (
                    <div>
                      <h3 className="text-xs font-bold uppercase tracking-[0.12em] text-[var(--workspace-muted)]">
                        {t("practiceForNextTime")}
                      </h3>
                      {rehearsal.correctionNotes ? (
                        <p className="mt-2 line-clamp-3 text-sm leading-6 text-[var(--workspace-muted)]">
                          {rehearsal.correctionNotes}
                        </p>
                      ) : null}
                      {rehearsal.practiceSections.length > 0 ? (
                        <ul className="mt-3 flex flex-wrap gap-2">
                          {rehearsal.practiceSections.map((section) => (
                            <li className="min-w-0 max-w-full" key={section.id}>
                              <OptionalHomeLink
                                className="inline-flex min-h-9 max-w-full min-w-0 items-center rounded-lg border border-[var(--workspace-border)] bg-[var(--workspace-chip)] px-3 py-1.5 text-xs font-semibold outline-none focus-visible:ring-2 focus-visible:ring-[var(--workspace-accent)]"
                                href={
                                  resourceLinksEnabled
                                    ? section.href
                                    : null
                                }
                              >
                                <span className="min-w-0 whitespace-normal break-words">
                                  {section.title} · {section.pieceTitle}
                                </span>
                              </OptionalHomeLink>
                            </li>
                          ))}
                          {rehearsal.practiceSectionOverflow > 0 ? (
                            <li className="inline-flex min-h-9 items-center px-2 text-xs font-semibold text-[var(--workspace-muted)]">
                              {t("moreCount", { count: rehearsal.practiceSectionOverflow })}
                            </li>
                          ) : null}
                        </ul>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}

          {sections.homework ? (
            <div className="mt-5 border-t border-[var(--workspace-border)] pt-4">
              <h3 className="text-xs font-bold uppercase tracking-[0.12em] text-[var(--workspace-muted)]">
                {t("homework")}
              </h3>
              <p className="mt-2 line-clamp-3 text-sm leading-6 text-[var(--workspace-muted)]">
                {rehearsal.homeworkNotes}
              </p>
            </div>
          ) : null}
        </div>
      ) : (
        <HomeEmptyState text={t(model.enabledFeatures.rehearsals
          ? "empty.noLastRehearsal"
          : "empty.guestRehearsalNotes")} />
      )}
    </WorkspaceModule>
  );
}

async function WorkspaceVoiceGroup({
  className,
  model,
  profileHref,
  voiceGroupName,
}: {
  className: string;
  model: MemberHomeViewModel;
  profileHref?: string | null;
  voiceGroupName: string | null;
}) {
  const t = await getTranslations("memberHome");

  return (
    <WorkspaceModule
      actionHref={profileHref ?? undefined}
      actionLabel={profileHref ? t("viewProfile") : undefined}
      className={className}
      icon="users"
      id="workspace-voice"
      title={t("myVoiceGroup")}
    >
      <p className="text-2xl font-bold">{voiceGroupName ?? t("voiceNotSet")}</p>
      {model.voiceGroup.loadFailed ? (
        <p className="mt-3 text-sm text-[var(--workspace-muted)]">{t("empty.voiceGroupFailed")}</p>
      ) : model.voiceGroup.members.length > 0 ? (
        <ul className="mt-4 divide-y divide-[var(--workspace-border)] border-y border-[var(--workspace-border)]">
          {model.voiceGroup.members.map((member) => (
            <li className="flex min-h-10 items-center justify-between gap-3 text-sm" key={member.id}>
              <span className="truncate">{member.displayName ?? t("unnamedMember")}</span>
              {member.isCurrentUser ? <span className="rounded-full bg-[var(--workspace-chip)] px-2 py-1 text-xs font-semibold text-[var(--workspace-muted)]">{t("you")}</span> : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-sm leading-6 text-[var(--workspace-muted)]">
          {voiceGroupName ? t("empty.noVoiceMembers") : t("empty.noVoiceAssigned")}
        </p>
      )}
      {model.voiceGroup.memberOverflow > 0 ? (
        <p className="mt-2 text-xs font-semibold text-[var(--workspace-muted)]">
          {t("moreCount", { count: model.voiceGroup.memberOverflow })}
        </p>
      ) : null}
    </WorkspaceModule>
  );
}

function OptionalHomeLink({
  children,
  className,
  href,
}: {
  children: ReactNode;
  className: string;
  href: string | null;
}) {
  return href ? (
    <Link className={className} href={href}>
      {children}
    </Link>
  ) : (
    <div className={className}>{children}</div>
  );
}

function WorkspaceModule({
  actionHref,
  actionLabel,
  children,
  className = "",
  highlighted = false,
  icon,
  id,
  title,
}: {
  actionHref?: string;
  actionLabel?: string;
  children: ReactNode;
  className?: string;
  highlighted?: boolean;
  icon: WorkspaceIconName;
  id: string;
  title: string;
}) {
  return (
    <section className={`min-w-0 rounded-xl border border-[var(--workspace-border)] p-4 sm:p-5 ${highlighted ? "bg-[color-mix(in_srgb,var(--workspace-accent-soft)_32%,var(--workspace-surface))] shadow-[var(--workspace-shadow)]" : "bg-[var(--workspace-surface)]"} ${className}`} aria-labelledby={id}>
      <div className="mb-4 flex items-center justify-between gap-3 border-b border-[var(--workspace-border)]/65 pb-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="grid size-7 shrink-0 place-items-center rounded-md bg-[var(--workspace-accent-soft)] text-[var(--workspace-accent)]">
            <WorkspaceIcon className="size-3.5" name={icon} />
          </span>
          <h2 className="[overflow-wrap:anywhere] text-xs font-bold uppercase tracking-[0.09em]" id={id}>{title}</h2>
        </div>
        {actionHref && actionLabel ? (
          <Link className="inline-flex min-h-9 shrink-0 items-center text-xs font-semibold text-[var(--workspace-accent-text)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--workspace-accent)]" href={actionHref}>
            {actionLabel}
          </Link>
        ) : null}
      </div>
      {children}
    </section>
  );
}

function WorkspaceSummaryCell({ label, meta, value }: { label: string; meta: string | null; value: string }) {
  return (
    <div className="grid min-w-0 grid-cols-[32%_minmax(0,1fr)] items-baseline gap-x-2 py-2 sm:block sm:px-4 sm:py-3 sm:first:pl-0 sm:last:pr-0">
      <p className="text-[0.72rem] font-bold uppercase tracking-[0.08em] text-[var(--workspace-muted)]">{label}</p>
      <p className="break-words text-sm font-bold leading-5 sm:mt-1">{value}</p>
      {meta ? <p className="col-start-2 break-words text-xs leading-5 sm:mt-1 text-[var(--workspace-muted)]">{meta}</p> : null}
    </div>
  );
}

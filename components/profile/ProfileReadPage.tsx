import { ORGANIZATION_SETTINGS_ID } from "@/lib/organization/constants";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { InstallAppCard } from "@/components/InstallAppCard";
import { LanguageSelector } from "@/components/LanguageSelector";
import { PageHeader } from "@/components/PageHeader";
import { isAccountDeletionAvailable } from "@/lib/account-deletion/pending-lock";
import { ScopedProfileForm } from "@/components/profile/ScopedProfileForm";
import { CalendarSubscriptionCard } from "@/components/profile/CalendarSubscriptionCard";
import { ThemeToggle } from "@/components/ThemeToggle";
import { OfflineStorageManager } from "@/components/offline/OfflineStorageManager";
import { loadPublishedConcerts } from "@/lib/concerts/read-model";
import { canUseOfflineMode } from "@/lib/offline/access";
import { buildOrganizationScopedPath } from "@/lib/access/organization-route";
import {
  loadProfileReadData,
  type ProfileReadContext,
} from "@/lib/profile/read-model";

export async function ProfileReadPage({
  context,
  organizationName,
}: {
  context: ProfileReadContext;
  organizationName: string;
}) {
  const [t, common, roles, accountExit, data, accountDeletionAvailable] =
    await Promise.all([
      getTranslations("profile"),
      getTranslations("common"),
      getTranslations("profile.roles"),
      getTranslations("accountExit"),
      loadProfileReadData(context),
      isAccountDeletionAvailable(),
    ]);

  if (!data) {
    notFound();
  }

  const { calendarSubscriptionActive, ensembleMemberships, membership, profile } = data;
  const offlineEnabled = canUseOfflineMode(membership.role);
  const offlineConcerts = offlineEnabled ? await loadPublishedConcerts(context, "upcoming") : [];
  const email =
    membership.email_normalized ??
    profile?.email_normalized ??
    common("notAvailable");

  return (
    <div className="space-y-5">
      <PageHeader title={t("title")}>
        <p>{t("description")}</p>
      </PageHeader>

      <InstallAppCard />

      <section className="overflow-hidden rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] shadow-[var(--workspace-shadow)]">
        <h2 className="border-b border-[var(--workspace-border)] px-4 py-3 font-semibold text-slate-950 sm:px-5">
          {t("membershipDetails")}
        </h2>
        <dl className="divide-y divide-[var(--workspace-border)]">
          <ProfileField label={common("email")} value={email} />
          <ProfileField label={t("role")} value={roles(membership.role)} />
          <div className="grid gap-2 px-4 py-3 sm:grid-cols-[12rem_minmax(0,1fr)] sm:gap-4 sm:px-5">
            <dt className="text-sm font-semibold text-slate-600">
              {t("ensembles")}
            </dt>
            <dd>
              {ensembleMemberships.length > 0 ? (
                <ul className="space-y-2">
                  {ensembleMemberships.map((ensembleMembership) => (
                    <li
                      className="flex flex-wrap items-baseline gap-x-2 text-sm text-slate-950"
                      key={ensembleMembership.ensembleId}
                    >
                      <span className="font-semibold">
                        {ensembleMembership.ensembleName}
                      </span>
                      <span aria-hidden="true" className="text-slate-400">·</span>
                      <span>
                        {ensembleMembership.voiceGroupName ?? t("noVoiceGroup")}
                      </span>
                      {ensembleMembership.ensembleStatus === "archived" ? (
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">
                          {t("archivedEnsemble")}
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-slate-600">
                  {t("noEnsembleParticipation")}
                </p>
              )}
            </dd>
          </div>
        </dl>
      </section>

      <ScopedProfileForm
        initialDisplayName={membership.display_name ?? ""}
        organizationId={ORGANIZATION_SETTINGS_ID}
        organizationName={organizationName}
      />

      <section className="divide-y divide-[var(--workspace-border)] overflow-hidden rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] shadow-[var(--workspace-shadow)]">
        <div className="flex min-h-20 items-center justify-between gap-4 p-4 sm:px-5">
          <h2 className="font-semibold text-slate-950">{t("appearance")}</h2>
          <ThemeToggle />
        </div>
        <div className="flex min-h-20 items-center justify-between gap-4 p-4 sm:px-5">
          <div>
            <h2 className="font-semibold text-slate-950">{t("language")}</h2>
            <p className="mt-1 text-sm text-slate-600">
              {t("languageDescription")}
            </p>
          </div>
          <LanguageSelector />
        </div>
      </section>

      {membership.role !== "guest" ? (
        <CalendarSubscriptionCard
          initialActive={calendarSubscriptionActive}
          organizationId={ORGANIZATION_SETTINGS_ID}
        />
      ) : null}

      {offlineEnabled ? (
        <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-4 shadow-[var(--workspace-shadow)] sm:p-5">
          <div>
            <h2 className="font-semibold text-[var(--workspace-text)]">{t("offlineTitle")}</h2>
            <p className="mt-1 text-sm text-[var(--workspace-text-muted)]">{t("offlineDescription")}</p>
          </div>
          <Link className="inline-flex min-h-11 items-center rounded-lg border border-[var(--workspace-border)] px-4 py-2 text-sm font-semibold text-[var(--workspace-text)] hover:bg-[var(--workspace-surface-muted)]" href={buildOrganizationScopedPath(ORGANIZATION_SETTINGS_ID, ["offline"])}>
            {t("offlineAction")}
          </Link>
        </section>
      ) : null}

      <OfflineStorageManager
        availableConcerts={offlineConcerts.map((concert) => ({ id: concert.id, title: concert.title }))}
        enabled={offlineEnabled}
        partition={{
          membershipId: context.choirContext.membershipId,
          organizationId: context.choirContext.organizationId,
          userId: context.choirContext.userId,
        }}
      />

      {accountDeletionAvailable ? (
        <section className="overflow-hidden rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] shadow-[var(--workspace-shadow)]">
          <h2 className="border-b border-[var(--workspace-border)] px-4 py-3 font-semibold text-slate-950 sm:px-5">
            {accountExit("sectionTitle")}
          </h2>
          <div className="space-y-3 px-4 py-4 sm:px-5">
            <p className="text-sm leading-6 text-[var(--workspace-text-muted)]">
              {accountExit("sectionDescription")}
            </p>
            <Link
              className="inline-flex min-h-11 items-center rounded-lg border border-[var(--danger-border)] bg-[var(--danger-surface)] px-4 py-2 text-sm font-semibold text-[var(--danger-text)]"
              href="/account/delete"
            >
              {accountExit("start")}
            </Link>
          </div>
        </section>
      ) : null}
    </div>
  );
}

function ProfileField({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid gap-1 px-4 py-3 sm:grid-cols-[12rem_minmax(0,1fr)] sm:gap-4 sm:px-5">
      <dt className="text-sm font-semibold text-slate-600">{label}</dt>
      <dd className="break-words text-sm text-slate-950">{value}</dd>
    </div>
  );
}

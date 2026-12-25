import { getTranslations } from "next-intl/server";
import {
  WorkspaceActionLink,
  WorkspaceEmptyState,
  WorkspaceModule,
  WorkspaceModuleHeader,
  WorkspacePageHeader,
  WorkspaceStatusChip,
} from "@/components/workspace/Workspace";
import { AdminInvitationCard } from "@/components/admin/AdminMemberControls";
import {
  OwnerAdminRowControls,
  OwnerAdminGovernanceForm,
  OwnerAppointAdminForm,
} from "@/components/owner/OwnerAdministrationControls";
import type { OwnerAdministrationModel } from "@/lib/owner/administration";
import { buildOrganizationScopedPath } from "@/lib/access/organization-route";

export async function OwnerAdministration({
  model,
}: {
  model: OwnerAdministrationModel;
}) {
  const [t, dashboard] = await Promise.all([
    getTranslations("owner"),
    getTranslations("dashboard"),
  ]);
  const membersHref = buildOrganizationScopedPath(model.organizationId, [
    "admin",
    "members",
  ]);

  return (
    <div className="space-y-6">
      <WorkspacePageHeader
        description={t("members.description")}
        eyebrow={t("eyebrow")}
        title={t("members.title")}
      />

      <div className="grid gap-4">
        <WorkspaceModule>
          <WorkspaceModuleHeader icon="user" title={t("members.ownerTitle")} />
          <p className="text-lg font-bold text-[var(--workspace-text)]">
            {model.owner?.displayName ?? dashboard("unnamedMember")}
          </p>
          <p className="mt-2 text-sm text-[var(--workspace-text-muted)]">
            {t("members.ownerRules")}
          </p>
        </WorkspaceModule>
      </div>

      <WorkspaceModule>
        <WorkspaceModuleHeader
          icon="target"
          title={t("members.adminGovernanceTitle")}
        />
        <OwnerAdminGovernanceForm
          adminsCanManageAdmins={model.adminsCanManageAdmins}
        />
      </WorkspaceModule>

      <WorkspaceModule>
        <WorkspaceModuleHeader
          action={
            <WorkspaceStatusChip tone="neutral">
              {String(model.admins.length)}
            </WorkspaceStatusChip>
          }
          icon="users"
          title={t("members.adminsTitle")}
        />
        {model.admins.length > 0 ? (
          <ul className="divide-y divide-[var(--workspace-border)]">
            {model.admins.map((admin) => (
              <li
                className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                key={admin.id}
              >
                <div className="min-w-0">
                  <p className="truncate font-semibold text-[var(--workspace-text)]">
                    {admin.displayName || dashboard("unnamedMember")}
                  </p>
                </div>
                <OwnerAdminRowControls
                  admin={admin}
                  transferable={model.transferCandidates.some(
                    (candidate) => candidate.id === admin.id,
                  )}
                />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-[var(--workspace-text-muted)]">
            {t("members.noAdmins")}
          </p>
        )}
        <div className="mt-5 border-t border-[var(--workspace-border)] pt-4">
          <OwnerAppointAdminForm
            candidates={model.appointableMembers}
          />
        </div>
      </WorkspaceModule>

      <WorkspaceModule tone="muted">
        <WorkspaceModuleHeader
          icon="target"
          title={t("members.transferTitle")}
        />
        <p className="text-sm text-[var(--workspace-text-muted)]">
          {model.transferCandidates.length > 0
            ? t("members.transferExplanation")
            : t("members.transferNoCandidates")}
        </p>
        <ul className="mt-3 space-y-1.5 text-sm text-[var(--workspace-text-muted)]">
          <li>{t("members.guardrails.lastOwner")}</li>
          <li>{t("members.guardrails.selfChange")}</li>
          <li>{t("members.guardrails.activeAdminOnly")}</li>
        </ul>
      </WorkspaceModule>

      <WorkspaceModule>
        <WorkspaceModuleHeader
          action={
            <WorkspaceStatusChip tone="neutral">
              {String(model.pendingApprovals.length)}
            </WorkspaceStatusChip>
          }
          icon="clock"
          title={t("members.pendingTitle")}
        />
        {model.pendingApprovals.length > 0 ? (
          <ul className="space-y-1.5 text-sm text-[var(--workspace-text)]">
            {model.pendingApprovals.map((person) => (
              <li className="truncate" key={person.id}>
                {person.displayName || dashboard("unnamedMember")}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-[var(--workspace-text-muted)]">
            {t("members.noPending")}
          </p>
        )}
        <div className="mt-4">
          <WorkspaceActionLink href={membersHref} variant="primary">
            {t("members.openDirectory")}
          </WorkspaceActionLink>
        </div>
      </WorkspaceModule>

      <section className="space-y-3">
        <h2 className="font-semibold text-[var(--workspace-text)]">
          {t("members.invitationsTitle")}
        </h2>
        {model.invitations.length > 0 ? (
          <div className="divide-y divide-[var(--workspace-border)] overflow-hidden rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)]">
            {model.invitations.map((invitation) => (
              <AdminInvitationCard
                canManageAdminAuthority
                invitation={invitation}
                key={invitation.id}
              />
            ))}
          </div>
        ) : (
          <WorkspaceEmptyState icon="users">
            {t("members.noInvitations")}
          </WorkspaceEmptyState>
        )}
      </section>
    </div>
  );
}

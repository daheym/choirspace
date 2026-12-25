"use client";

import { useEffect, useReducer, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { useTranslations } from "next-intl";
import { ConfirmationDialogSubmitButton } from "@/components/ConfirmationDialogSubmitButton";
import { useScopedAdminAction } from "@/components/admin/ScopedAdminMutationProvider";
import { EnsembleAssignmentFields } from "@/components/admin/EnsembleAssignmentFields";
import {
  approveScopedMemberAction,
  cancelScopedMemberInvitationAction,
  deactivateScopedMemberAction,
  deleteScopedMemberInvitationAction,
  reactivateScopedMemberAction,
  rejectScopedMemberAction,
  removeScopedMemberAction,
  resendScopedMemberInvitationAction,
  transferScopedOrganizationOwnershipAction,
  updateScopedMemberRoleAction,
} from "@/lib/actions/scoped-admin-control-plane";
import type {
  AdminMemberDirectoryInvitation,
  AdminMemberDirectoryMember,
  AdminMemberDirectoryModel,
} from "@/lib/admin/members";
import {
  RESEND_INVITATION_CLIENT_COOLDOWN_SECONDS,
  resendCooldownRemainingSeconds,
  canManuallyApproveMembership,
} from "@/lib/member-onboarding";
import type { UserRole } from "@/types/database";

export function AdminMemberControls({
  actor,
  canManageAdminAuthority,
  ensembles,
  member,
}: {
  actor: AdminMemberDirectoryModel["actor"];
  canManageAdminAuthority: boolean;
  ensembles: AdminMemberDirectoryModel["ensembles"];
  member: AdminMemberDirectoryMember;
}) {
  const adminT = useTranslations("admin");
  const onboardingT = useTranslations("admin.memberOnboarding");
  const approve = useScopedAdminAction(
    approveScopedMemberAction,
  );
  const updateRole = useScopedAdminAction(
    updateScopedMemberRoleAction,
  );
  const deactivate = useScopedAdminAction(
    deactivateScopedMemberAction,
  );
  const reactivate = useScopedAdminAction(
    reactivateScopedMemberAction,
  );
  const reject = useScopedAdminAction(
    rejectScopedMemberAction,
  );
  const remove = useScopedAdminAction(
    removeScopedMemberAction,
  );
  const transferOwnership = useScopedAdminAction(
    transferScopedOrganizationOwnershipAction,
  );
  const isSelf = member.id === actor.membershipId;
  const hasOpenAdminInvitation =
    member.invitation?.intendedRole === "admin" &&
    !member.invitation.acceptedAt &&
    !member.invitation.cancelledAt;
  const targetRepresentsAdminAuthority =
    member.role === "admin" || hasOpenAdminInvitation;
  const actorMayManageTargetAdmin =
    !targetRepresentsAdminAuthority || canManageAdminAuthority;
  const memberIdentity =
    member.displayName || member.email || adminT("memberIdentityFallback");
  const canApprove =
    canManuallyApproveMembership({
      onboardingMethod: member.onboardingMethod,
      role: member.role,
      status: member.status,
    }) && actorMayManageTargetAdmin;
  const canUpdateRole =
    member.status === "active" &&
    member.role !== "owner" &&
    !isSelf &&
    actorMayManageTargetAdmin;
  const canReactivate =
    member.status === "inactive" &&
    member.role !== "owner" &&
    !isSelf &&
    actorMayManageTargetAdmin;
  const canDeactivate = canUpdateRole;
  const canReject =
    member.status === "pending" && !isSelf && actorMayManageTargetAdmin;
  const canRemove =
    member.role !== "owner" &&
    !isSelf &&
    actorMayManageTargetAdmin;
  const canTransferOwnership =
    actor.role === "owner" &&
    member.status === "active" &&
    member.role === "admin";
  const allowAcceptedSetupResend =
    member.status === "active" &&
    member.role !== "owner" &&
    actorMayManageTargetAdmin &&
    ["admin_created", "admin_invite"].includes(member.onboardingMethod) &&
    ["setup_required", "delivery_failed"].includes(
      member.accountSetupStatus,
    );
  const invitationActions = member.invitation
    ? invitationControlState(member.invitation, allowAcceptedSetupResend)
    : null;
  const canShowInvitationActions = Boolean(
    member.invitation &&
    invitationActions &&
    (member.invitation.intendedRole !== "admin" || canManageAdminAuthority) &&
    (invitationActions.canResend ||
      invitationActions.canCancel ||
      invitationActions.canDelete),
  );
  const showAuthorityNotice =
    targetRepresentsAdminAuthority && !canManageAdminAuthority;
  const hasCompactActions =
    canDeactivate ||
    canRemove ||
    canReject ||
    canShowInvitationActions ||
    canTransferOwnership;

  if (
    !showAuthorityNotice &&
    !canApprove &&
    !canUpdateRole &&
    !canReactivate &&
    !hasCompactActions
  ) {
    return null;
  }

  return (
    <section className="border-t border-[var(--workspace-border)] pt-3">
      <h4 className="text-sm font-bold text-[var(--workspace-text)]">
        {adminT("memberActions")}
      </h4>
      <div className="mt-2 grid grid-cols-1 gap-3">
        {showAuthorityNotice ? (
          <p className="order-1 rounded-lg border border-[var(--workspace-border)] bg-[var(--workspace-surface-muted)] px-4 py-3 text-sm text-[var(--workspace-text-muted)]">
            {onboardingT("adminManagementRestricted")}
          </p>
        ) : null}

        {canApprove ? (
          <form action={approve} className="contents">
            <input name="id" type="hidden" value={member.id} />
            <div className="order-1 space-y-3 rounded-lg border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-3">
              <label className="grid grid-cols-1 gap-1 text-sm font-semibold">
                <span>{onboardingT("displayName")}</span>
                <input
                  className={inputClass}
                  defaultValue={member.displayName ?? ""}
                  maxLength={120}
                  name="display_name"
                />
              </label>
              <RoleFields
                canManageAdminAuthority={canManageAdminAuthority}
                ensembles={ensembles}
                initialAssignments={
                  member.invitation?.ensembleAssignments ??
                  member.ensembleAssignments
                }
                member={member}
              />
            </div>
            <div className="order-3 flex flex-wrap gap-2">
              <PendingButton
                label={adminT("memberRoles.approveRole", {
                  role: adminT("memberRoles.roles.member"),
                })}
                pendingLabel={onboardingT("submitting")}
              />
            </div>
          </form>
        ) : null}

        {canUpdateRole ? (
          <form action={updateRole} className="contents">
            <input name="id" type="hidden" value={member.id} />
            <div className="order-1 rounded-lg border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-3">
              <RoleFields
                canManageAdminAuthority={canManageAdminAuthority}
                ensembles={ensembles}
                initialAssignments={member.ensembleAssignments}
                member={member}
              />
            </div>
            <div className="order-3 flex flex-wrap gap-2">
              <PendingButton
                label={adminT("memberRoles.saveChanges")}
                pendingLabel={onboardingT("submitting")}
              />
            </div>
          </form>
        ) : null}

        {canReactivate ? (
          <form action={reactivate} className="contents">
            <input name="id" type="hidden" value={member.id} />
            <div className="order-1 rounded-lg border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-3">
              <EnsembleAssignmentFields
                ensembles={ensembles}
                initialAssignments={member.ensembleAssignments}
                role={member.role}
              />
            </div>
            <div className="order-3 flex flex-wrap gap-2">
              <PendingButton
                label={adminT("reactivateMember")}
                pendingLabel={onboardingT("submitting")}
              />
            </div>
          </form>
        ) : null}

        {hasCompactActions ? (
          <div className="order-2 flex flex-wrap gap-2">
            {canDeactivate ? (
              <form action={deactivate}>
                <input name="id" type="hidden" value={member.id} />
                <ConfirmationDialogSubmitButton
                  cancelLabel={adminT("confirmation.cancel")}
                  className={dangerButtonClass}
                  confirmLabel={adminT("confirmation.confirm")}
                  message={
                    <>
                      <p className="font-semibold text-[var(--workspace-text)]">
                        {memberIdentity}
                      </p>
                      <p>{adminT("confirm.deactivateMember")}</p>
                    </>
                  }
                  pendingLabel={onboardingT("submitting")}
                  title={adminT("confirmation.title")}
                >
                  {adminT("deactivateMember")}
                </ConfirmationDialogSubmitButton>
              </form>
            ) : null}
            {/* Removing the account follows deactivation in the stable action order. */}
            {canRemove ? (
              <form action={remove}>
                <input name="id" type="hidden" value={member.id} />
                <ConfirmationDialogSubmitButton
                  cancelLabel={adminT("confirmation.cancel")}
                  className={dangerButtonClass}
                  confirmLabel={adminT("confirmation.confirm")}
                  message={
                    <>
                      <p className="font-semibold text-[var(--workspace-text)]">
                        {memberIdentity}
                      </p>
                      <p>{adminT("confirm.removeMember")}</p>
                    </>
                  }
                  pendingLabel={onboardingT("submitting")}
                  title={adminT("confirmation.title")}
                >
                  {adminT("removeMember")}
                </ConfirmationDialogSubmitButton>
              </form>
            ) : null}
            {canReject ? (
              <form action={reject}>
                <input name="id" type="hidden" value={member.id} />
                <ConfirmationDialogSubmitButton
                  cancelLabel={adminT("confirmation.cancel")}
                  className={dangerButtonClass}
                  confirmLabel={adminT("confirmation.confirm")}
                  message={
                    <>
                      <p className="font-semibold text-[var(--workspace-text)]">
                        {memberIdentity}
                      </p>
                      <p>{adminT("memberRoles.confirmReject")}</p>
                    </>
                  }
                  pendingLabel={onboardingT("submitting")}
                  title={adminT("confirmation.title")}
                >
                  {adminT("memberRoles.reject")}
                </ConfirmationDialogSubmitButton>
              </form>
            ) : null}

            {member.invitation && canShowInvitationActions ? (
              <AdminInvitationControls
                allowAcceptedSetupResend={allowAcceptedSetupResend}
                canManageAdminAuthority={canManageAdminAuthority}
                inline
                invitation={member.invitation}
                showRestrictedMessage={false}
              />
            ) : null}

            {canTransferOwnership ? (
              <form action={transferOwnership}>
                <input name="id" type="hidden" value={member.id} />
                <ConfirmationDialogSubmitButton
                  cancelLabel={adminT("confirmation.cancel")}
                  className={dangerButtonClass}
                  confirmLabel={adminT("confirmation.confirm")}
                  message={adminT("memberRoles.confirmTransferOwnership")}
                  pendingLabel={onboardingT("submitting")}
                  title={adminT("confirmation.title")}
                >
                  {adminT("memberRoles.transferOwnership")}
                </ConfirmationDialogSubmitButton>
              </form>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}

export function AdminInvitationCard({
  canManageAdminAuthority,
  invitation,
}: {
  canManageAdminAuthority: boolean;
  invitation: AdminMemberDirectoryInvitation;
}) {
  const t = useTranslations("admin.memberOnboarding");
  return (
    <article className="space-y-3 p-4">
      <div>
        <h3 className="font-semibold text-[var(--workspace-text)]">
          {invitation.displayName || invitation.email}
        </h3>
        <p className="text-sm text-[var(--workspace-text-muted)]">
          {invitation.email} {" / "} {formatAssignmentSummary(
            invitation.ensembleAssignments,
            t("noEnsembleAssignments"),
          )}
        </p>
      </div>
      <AdminInvitationControls
        canManageAdminAuthority={canManageAdminAuthority}
        invitation={invitation}
      />
    </article>
  );
}

function AdminInvitationControls({
  allowAcceptedSetupResend = false,
  canManageAdminAuthority,
  inline = false,
  invitation,
  showRestrictedMessage = true,
}: {
  allowAcceptedSetupResend?: boolean;
  canManageAdminAuthority: boolean;
  inline?: boolean;
  invitation: AdminMemberDirectoryInvitation;
  showRestrictedMessage?: boolean;
}) {
  const adminT = useTranslations("admin");
  const t = useTranslations("admin.memberOnboarding");
  const resend = useScopedAdminAction(
    resendScopedMemberInvitationAction,
  );
  const cancel = useScopedAdminAction(
    cancelScopedMemberInvitationAction,
  );
  const deleteFailed = useScopedAdminAction(
    deleteScopedMemberInvitationAction,
  );
  const { canCancel, canDelete, canResend, isOpen } = invitationControlState(
    invitation,
    allowAcceptedSetupResend,
  );
  const mayManageInvitation =
    invitation.intendedRole !== "admin" || canManageAdminAuthority;

  if (!canResend && !canCancel && !canDelete) {
    return null;
  }

  if (!mayManageInvitation) {
    return showRestrictedMessage ? (
      <p className="rounded-lg border border-[var(--workspace-border)] bg-[var(--workspace-surface-muted)] px-4 py-3 text-sm text-[var(--workspace-text-muted)]">
        {t("adminManagementRestricted")}
      </p>
    ) : null;
  }

  const controls = (
    <>
      {canResend ? (
        <form action={resend}>
          <input name="invitation_id" type="hidden" value={invitation.id} />
          <ResendInvitationButton setupLink={!isOpen} />
        </form>
      ) : null}
      {canCancel ? (
        <form action={cancel}>
          <input name="invitation_id" type="hidden" value={invitation.id} />
          <ConfirmationDialogSubmitButton
            cancelLabel={adminT("confirmation.cancel")}
            className={dangerButtonClass}
            confirmLabel={adminT("confirmation.confirm")}
            message={t("confirmCancel", { email: invitation.email })}
            pendingLabel={t("submitting")}
            title={adminT("confirmation.title")}
          >
            {t("actions.cancel")}
          </ConfirmationDialogSubmitButton>
        </form>
      ) : null}
      {canDelete ? (
        <form action={deleteFailed}>
          <input name="invitation_id" type="hidden" value={invitation.id} />
          <ConfirmationDialogSubmitButton
            cancelLabel={adminT("confirmation.cancel")}
            className={dangerButtonClass}
            confirmLabel={adminT("confirmation.confirm")}
            message={t("confirmDeleteInvitation", { email: invitation.email })}
            pendingLabel={t("submitting")}
            title={adminT("confirmation.title")}
          >
            {t("actions.deleteInvitation")}
          </ConfirmationDialogSubmitButton>
        </form>
      ) : null}
    </>
  );

  if (inline) return controls;

  return (
    <div className="flex flex-wrap gap-2 rounded-lg border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-2.5">
      {controls}
    </div>
  );
}

function invitationControlState(
  invitation: AdminMemberDirectoryInvitation,
  allowAcceptedSetupResend: boolean,
) {
  const isOpen = !invitation.acceptedAt && !invitation.cancelledAt;
  return {
    canCancel:
      isOpen && invitation.onboardingMethod === "admin_invite",
    canDelete: isOpen && invitation.deliveryStatus === "failed",
    canResend:
      isOpen ||
      (allowAcceptedSetupResend &&
        !invitation.cancelledAt),
    isOpen,
  };
}

function RoleFields({
  canManageAdminAuthority,
  ensembles,
  initialAssignments,
  member,
}: {
  canManageAdminAuthority: boolean;
  ensembles: AdminMemberDirectoryModel["ensembles"];
  initialAssignments: AdminMemberDirectoryMember["ensembleAssignments"];
  member: AdminMemberDirectoryMember;
}) {
  const t = useTranslations("admin.memberOnboarding");
  const [role, setRole] = useState<UserRole>(
    member.role === "owner" ? "member" : member.role,
  );
  return (
    <div className="grid grid-cols-1 gap-3">
      <label className="grid grid-cols-1 gap-1 text-sm font-semibold">
        <span>{t("role")}</span>
        <select
          className={inputClass}
          name="role"
          onChange={(event) => setRole(event.target.value as UserRole)}
          value={role}
        >
          <option value="member">{t("roles.member")}</option>
          <option value="guest">{t("roles.guest")}</option>
          {canManageAdminAuthority ? (
            <option value="admin">{t("roles.admin")}</option>
          ) : null}
        </select>
      </label>
      <EnsembleAssignmentFields
        ensembles={ensembles}
        initialAssignments={initialAssignments.map((assignment) => ({
          ensembleId: assignment.ensembleId,
          voiceGroupId: assignment.voiceGroupId,
        }))}
        key={role}
        role={role}
      />
      {role === "guest" ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="flex min-h-10 items-center gap-2 self-end text-sm font-semibold">
            <input defaultChecked={member.guestCanViewSheetMusic} name="guest_can_view_sheet_music" type="checkbox" />
            {t("guestSheetMusic")}
          </label>
          <label className="grid grid-cols-1 gap-1 text-sm font-semibold">
            <span>{t("guestExpiry")}</span>
            <input className={inputClass} defaultValue={toLocalDateTime(member.guestAccessExpiresAt)} name="guest_access_expires_at" type="datetime-local" />
          </label>
        </div>
      ) : null}
    </div>
  );
}

function formatAssignmentSummary(
  assignments: AdminMemberDirectoryInvitation["ensembleAssignments"],
  emptyLabel: string,
) {
  if (assignments.length === 0) return emptyLabel;
  return assignments.map((assignment) =>
    assignment.voiceGroupName
      ? `${assignment.ensembleName} (${assignment.voiceGroupName})`
      : assignment.ensembleName,
  ).join(", ");
}

function PendingButton({
  label,
  pendingLabel,
  secondary = false,
}: {
  label: string;
  pendingLabel: string;
  secondary?: boolean;
}) {
  const { pending } = useFormStatus();
  return (
    <button
      aria-disabled={pending}
      className={secondary ? secondaryButtonClass : primaryButtonClass}
      disabled={pending}
      type="submit"
    >
      {pending ? pendingLabel : label}
    </button>
  );
}

// The server-side 429 from Supabase Auth's per-recipient send cooldown stays
// authoritative (lib/actions/member-onboarding.ts surfaces it as a dedicated
// "wait a moment" state). This is only a client-side debounce so an admin
// cannot fire several resend requests before the first one even completes.
function ResendInvitationButton({ setupLink = false }: { setupLink?: boolean }) {
  const t = useTranslations("admin.memberOnboarding");
  const { pending } = useFormStatus();
  const wasPending = useRef(false);
  const [cooldownEndsAt, setCooldownEndsAt] = useState<number | null>(null);
  // Reused only to force a re-render each second; the countdown itself is
  // derived from cooldownEndsAt + Date.now() during render, not stored.
  const [, forceCountdownTick] = useReducer((tick: number) => tick + 1, 0);

  useEffect(() => {
    if (wasPending.current && !pending) {
      setCooldownEndsAt(
        Date.now() + RESEND_INVITATION_CLIENT_COOLDOWN_SECONDS * 1000,
      );
    }
    wasPending.current = pending;
  }, [pending]);

  useEffect(() => {
    if (!cooldownEndsAt) {
      return;
    }

    const intervalId = window.setInterval(() => {
      if (resendCooldownRemainingSeconds(cooldownEndsAt) <= 0) {
        window.clearInterval(intervalId);
      }
      forceCountdownTick();
    }, 1000);

    return () => window.clearInterval(intervalId);
  }, [cooldownEndsAt]);

  const remainingSeconds = cooldownEndsAt
    ? resendCooldownRemainingSeconds(cooldownEndsAt)
    : 0;
  const cooling = remainingSeconds > 0;

  return (
    <button
      aria-disabled={pending || cooling}
      className={secondaryButtonClass}
      disabled={pending || cooling}
      type="submit"
    >
      {pending
        ? t("submitting")
        : cooling
          ? t("actions.resendCooldown", { seconds: remainingSeconds })
          : t(setupLink ? "actions.resendSetup" : "actions.resend")}
    </button>
  );
}

function toLocalDateTime(value: string | null) {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

const inputClass =
  "min-h-10 w-full min-w-0 rounded-lg border border-[var(--workspace-border-strong)] bg-[var(--workspace-surface)] px-3 text-sm";
const primaryButtonClass =
  "inline-flex min-h-10 items-center justify-center rounded-lg bg-[var(--workspace-accent)] px-4 py-2 text-sm font-semibold text-[var(--workspace-on-accent)] disabled:opacity-60";
const secondaryButtonClass =
  "inline-flex min-h-10 items-center justify-center rounded-lg border border-[var(--workspace-border-strong)] bg-white px-4 py-2 text-sm font-semibold text-slate-800 disabled:opacity-60";
const dangerButtonClass =
  "min-h-10 rounded-lg border border-red-300 bg-white px-4 py-2 text-sm font-semibold text-red-700 disabled:opacity-60";

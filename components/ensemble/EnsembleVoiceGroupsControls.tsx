"use client";

import { useActionState, useId } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { ConfirmationDialogSubmitButton } from "@/components/ConfirmationDialogSubmitButton";
import { SortableAdminList } from "@/components/SortableAdminList";
import { useScopedEnsembleAdminAction } from "@/components/admin/ScopedAdminMutationProvider";
import {
  WorkspaceEmptyState,
  WorkspaceModule,
  WorkspaceModuleHeader,
  WorkspaceStatusChip,
} from "@/components/workspace/Workspace";
import { initialEnsembleVoiceGroupActionState } from "@/lib/actions/ensemble-voice-group-action-state";
import {
  createScopedEnsembleVoiceGroupAction,
  deleteScopedEnsembleVoiceGroupAction,
  saveMyScopedEnsembleParticipationAction,
  saveScopedEnsembleVoiceGroupOrderAction,
  setScopedEnsembleVoiceGroupActiveAction,
  updateScopedEnsembleVoiceGroupAction,
} from "@/lib/actions/scoped-ensemble-control-plane";
import type {
  EnsembleSettingsModel,
  ManagedEnsembleVoiceGroup,
} from "@/lib/ensemble/settings-core";

const inputClass =
  "min-h-11 w-full rounded-lg border border-[var(--workspace-border-strong)] bg-[var(--workspace-surface)] px-3 text-sm text-[var(--workspace-text)] outline-none focus:border-[var(--workspace-focus)] focus:ring-2 focus:ring-[var(--workspace-focus)]/20";
const primaryButtonClass =
  "min-h-11 rounded-lg bg-[var(--workspace-accent)] px-4 py-2 text-sm font-semibold text-[var(--workspace-on-accent)] disabled:opacity-50";
const secondaryButtonClass =
  "min-h-11 rounded-lg border border-[var(--workspace-border-strong)] px-3 py-2 text-sm font-semibold text-[var(--workspace-text)] disabled:opacity-50";
const dangerButtonClass =
  "min-h-11 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-surface)] px-3 py-2 text-sm font-semibold text-[var(--danger-text)] disabled:opacity-50";

type MyParticipation = { voiceGroupId: string | null } | null;

export function EnsembleVoiceGroupsControls({
  membersHref,
  model,
  myParticipation,
}: {
  membersHref: string;
  model: EnsembleSettingsModel;
  myParticipation: MyParticipation;
}) {
  const t = useTranslations("ensembleSettings");

  return (
    <div className="space-y-6">
      <WorkspaceModule>
        <WorkspaceModuleHeader
          action={
            <Link className={secondaryButtonClass} href={membersHref}>
              {t("participants.manage")}
            </Link>
          }
          icon="users"
          title={t("participants.title")}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <SummaryValue
            label={t("participants.total")}
            value={t("participants.count", { count: model.participantCount })}
          />
          <SummaryValue
            label={t("participants.unassigned")}
            value={t("participants.count", {
              count: model.unassignedParticipantCount,
            })}
          />
        </div>
        <p className="mt-4 text-sm leading-6 text-[var(--workspace-text-muted)]">
          {t("participants.description")}
        </p>
      </WorkspaceModule>

      <CreateVoiceGroupForm />
      <MyParticipationForm
        participation={myParticipation}
        voiceGroups={model.voiceGroups}
      />

      <WorkspaceModule>
        <WorkspaceModuleHeader
          label={t("voiceGroups.count", { count: model.voiceGroups.length })}
          title={t("voiceGroups.title")}
        />
        {model.voiceGroups.length === 0 ? (
          <WorkspaceEmptyState icon="users">
            {t("voiceGroups.empty")}
          </WorkspaceEmptyState>
        ) : (
          <VoiceGroupSortableList voiceGroups={model.voiceGroups} />
        )}
      </WorkspaceModule>
    </div>
  );
}

function MyParticipationForm({
  participation,
  voiceGroups,
}: {
  participation: MyParticipation;
  voiceGroups: readonly ManagedEnsembleVoiceGroup[];
}) {
  const t = useTranslations("ensembleSettings");
  const buttons = useTranslations("buttons");
  const save = useScopedEnsembleAdminAction(saveMyScopedEnsembleParticipationAction);
  const [state, action, pending] = useActionState(save, initialEnsembleVoiceGroupActionState);
  const feedbackId = useId();
  return (
    <WorkspaceModule>
      <WorkspaceModuleHeader icon="users" title={t("myParticipation.title")} />
      <p className="mb-4 text-sm text-[var(--workspace-text-muted)]">
        {t("myParticipation.description")}
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <form action={action} className="flex flex-wrap items-end gap-3">
          <input name="intent" type="hidden" value={participation ? "update" : "join"} />
          <label className="grid gap-1 text-sm font-semibold">
            {t("myParticipation.group")}
            <select
              aria-describedby={feedbackId}
              className={inputClass}
              defaultValue={participation?.voiceGroupId ?? ""}
              key={participation?.voiceGroupId ?? "unassigned"}
              name="voice_group_id"
            >
              <option value="">{t("participants.unassigned")}</option>
              {voiceGroups.map((group) =>
                group.isActive || group.id === participation?.voiceGroupId ? (
                  <option disabled={!group.isActive} key={group.id} value={group.id}>
                    {group.name}
                  </option>
                ) : null,
              )}
            </select>
          </label>
          <button className={primaryButtonClass} disabled={pending} type="submit">
            {pending ? t("actions.saving") : participation
              ? t("myParticipation.update") : t("myParticipation.join")}
          </button>
        </form>
        {participation ? (
          <form action={action}>
            <input name="intent" type="hidden" value="leave" />
            <ConfirmationDialogSubmitButton
              cancelLabel={buttons("cancel")}
              className={secondaryButtonClass}
              confirmLabel={t("myParticipation.leave")}
              message={t("myParticipation.confirm")}
              pendingLabel={t("actions.saving")}
              title={t("myParticipation.leave")}
            >
              {t("myParticipation.leave")}
            </ConfirmationDialogSubmitButton>
          </form>
        ) : null}
      </div>
      <ActionFeedback id={feedbackId} state={state} />
    </WorkspaceModule>
  );
}

function VoiceGroupSortableList({
  voiceGroups,
}: {
  voiceGroups: readonly ManagedEnsembleVoiceGroup[];
}) {
  const t = useTranslations("ensembleSettings");
  const saveOrder = useScopedEnsembleAdminAction(
    saveScopedEnsembleVoiceGroupOrderAction,
  );

  return (
    <SortableAdminList
      cancelLabel={t("ordering.cancel")}
      errorMessage={t("ordering.error")}
      instructions={t("ordering.instructions")}
      items={voiceGroups.map((voiceGroup) => ({
        content: <VoiceGroupRow voiceGroup={voiceGroup} />,
        id: voiceGroup.id,
        label: voiceGroup.name,
      }))}
      moveLabel={t("ordering.move")}
      onSave={async (orderedIds) => {
        const formData = new FormData();
        for (const id of orderedIds) formData.append("ordered_ids", id);
        const result = await saveOrder(
          initialEnsembleVoiceGroupActionState,
          formData,
        );
        if (result.status !== "success") {
          throw new Error(result.messageKey ?? "save_failed");
        }
      }}
      saveLabel={t("ordering.save")}
      savedMessage={t("ordering.saved")}
      savingLabel={t("actions.saving")}
    />
  );
}

function CreateVoiceGroupForm() {
  const t = useTranslations("ensembleSettings");
  const action = useScopedEnsembleAdminAction(
    createScopedEnsembleVoiceGroupAction,
  );
  const [state, formAction, pending] = useActionState(
    action,
    initialEnsembleVoiceGroupActionState,
  );
  const feedbackId = useId();

  return (
    <WorkspaceModule>
      <WorkspaceModuleHeader icon="users" title={t("create.title")} />
      <form action={formAction} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <NameField feedbackId={feedbackId} name="name" required />
          <NameField feedbackId={feedbackId} name="short_name" />
        </div>
        <ActionFeedback id={feedbackId} state={state} />
        <button className={primaryButtonClass} disabled={pending} type="submit">
          {pending ? t("actions.saving") : t("create.action")}
        </button>
      </form>
    </WorkspaceModule>
  );
}

function VoiceGroupRow({
  voiceGroup,
}: {
  voiceGroup: ManagedEnsembleVoiceGroup;
}) {
  const t = useTranslations("ensembleSettings");
  const update = useScopedEnsembleAdminAction(
    updateScopedEnsembleVoiceGroupAction,
  );
  const setActive = useScopedEnsembleAdminAction(
    setScopedEnsembleVoiceGroupActiveAction,
  );
  const deleteGroup = useScopedEnsembleAdminAction(
    deleteScopedEnsembleVoiceGroupAction,
  );
  const [updateState, updateAction, updatePending] = useActionState(
    update,
    initialEnsembleVoiceGroupActionState,
  );
  const [activeState, activeAction, activePending] = useActionState(
    setActive,
    initialEnsembleVoiceGroupActionState,
  );
  const [deleteState, deleteAction, deletePending] = useActionState(
    deleteGroup,
    initialEnsembleVoiceGroupActionState,
  );
  const feedbackId = useId();
  const deleteBlocked = voiceGroup.references.total > 0;

  return (
    <article className="bg-[var(--workspace-surface-muted)] p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h3 className="font-bold text-[var(--workspace-text)]">
            {voiceGroup.name}
          </h3>
          <WorkspaceStatusChip tone={voiceGroup.isActive ? "success" : "neutral"}>
            {t(voiceGroup.isActive ? "status.active" : "status.inactive")}
          </WorkspaceStatusChip>
        </div>
        <span className="text-sm font-semibold text-[var(--workspace-text-muted)]">
          {t("participants.count", { count: voiceGroup.participantCount })}
        </span>
      </div>

      <form action={updateAction} className="mt-4 space-y-3">
        <input name="voice_group_id" type="hidden" value={voiceGroup.id} />
        <div className="grid gap-3 sm:grid-cols-2">
          <NameField
            defaultValue={voiceGroup.name}
            feedbackId={feedbackId}
            name="name"
            required
          />
          <NameField
            defaultValue={voiceGroup.shortName ?? ""}
            feedbackId={feedbackId}
            name="short_name"
          />
        </div>
        <ActionFeedback id={feedbackId} state={updateState} />
        <button className={secondaryButtonClass} disabled={updatePending} type="submit">
          {updatePending ? t("actions.saving") : t("actions.rename")}
        </button>
      </form>

      <div className="mt-4 flex flex-wrap gap-2 border-t border-[var(--workspace-border)] pt-4">
        <form action={activeAction}>
          <input name="voice_group_id" type="hidden" value={voiceGroup.id} />
          <input
            name="active"
            type="hidden"
            value={voiceGroup.isActive ? "false" : "true"}
          />
          <button
            className={secondaryButtonClass}
            disabled={activePending}
            type="submit"
          >
            {activePending
              ? t("actions.saving")
              : t(voiceGroup.isActive ? "actions.deactivate" : "actions.activate")}
          </button>
        </form>
        <form
          action={deleteAction}
          onSubmit={(event) => {
            if (!window.confirm(t("actions.confirmDelete", { name: voiceGroup.name }))) {
              event.preventDefault();
            }
          }}
        >
          <input name="voice_group_id" type="hidden" value={voiceGroup.id} />
          <button
            className={dangerButtonClass}
            disabled={deleteBlocked || deletePending}
            type="submit"
          >
            {deletePending ? t("actions.saving") : t("actions.delete")}
          </button>
        </form>
      </div>
      <ActionFeedback state={activeState} />
      <ActionFeedback state={deleteState} />
      {deleteBlocked ? (
        <div className="mt-3 rounded-lg border border-[var(--warning-border)] bg-[var(--workspace-warning-soft)] px-3 py-2 text-sm text-[var(--workspace-warning)]">
          <p className="font-semibold">{t("references.blocked")}</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs">
            {referenceEntries(voiceGroup).map(([key, count]) => (
              <li key={key}>{t(`references.${key}`, { count })}</li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="mt-3 text-xs text-[var(--workspace-text-muted)]">
          {t("references.unreferenced")}
        </p>
      )}
    </article>
  );
}

function NameField({
  defaultValue,
  feedbackId,
  name,
  required,
}: {
  defaultValue?: string;
  feedbackId: string;
  name: "name" | "short_name";
  required?: boolean;
}) {
  const t = useTranslations("ensembleSettings");
  return (
    <label className="grid gap-1.5 text-sm font-semibold">
      <span>{t(name === "name" ? "fields.name" : "fields.shortName")}</span>
      <input
        aria-describedby={feedbackId}
        className={inputClass}
        defaultValue={defaultValue}
        maxLength={name === "name" ? 80 : 20}
        name={name}
        required={required}
      />
    </label>
  );
}

function ActionFeedback({
  id,
  state,
}: {
  id?: string;
  state: typeof initialEnsembleVoiceGroupActionState;
}) {
  const t = useTranslations("ensembleSettings");
  if (!state.messageKey) return null;
  return (
    <p
      className={`mt-3 rounded-lg border px-3 py-2 text-sm ${
        state.status === "success"
          ? "border-[var(--workspace-success-border)] bg-[var(--workspace-success-soft)] text-[var(--workspace-success)]"
          : "border-[var(--warning-border)] bg-[var(--workspace-warning-soft)] text-[var(--workspace-warning)]"
      }`}
      id={id}
      role={state.status === "error" ? "alert" : "status"}
    >
      {t(`messages.${state.messageKey}`)}
    </p>
  );
}

function SummaryValue({ label, value }: { label: string; value: string }) {
  return (
    <div className="border-l-2 border-[var(--workspace-border-strong)] pl-3">
      <p className="text-xs font-bold uppercase tracking-[0.1em] text-[var(--workspace-text-muted)]">
        {label}
      </p>
      <p className="mt-1 text-xl font-bold text-[var(--workspace-text)]">{value}</p>
    </div>
  );
}

function referenceEntries(voiceGroup: ManagedEnsembleVoiceGroup) {
  return (
    [
      ["ensembleMemberships", voiceGroup.references.ensembleMemberships],
      ["rehearsalAudiences", voiceGroup.references.rehearsalAudiences],
      ["pieceFileAudiences", voiceGroup.references.pieceFileAudiences],
      [
        "practiceAssignmentAudiences",
        voiceGroup.references.practiceAssignmentAudiences,
      ],
      ["invitationAssignments", voiceGroup.references.invitationAssignments],
    ] as const
  ).filter((entry) => entry[1] > 0);
}

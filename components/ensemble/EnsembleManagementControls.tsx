"use client";

import { useActionState, useId } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useScopedAdminAction } from "@/components/admin/ScopedAdminMutationProvider";
import {
  WorkspaceEmptyState,
  WorkspaceModule,
  WorkspaceModuleHeader,
  WorkspaceStatusChip,
} from "@/components/workspace/Workspace";
import {
  archiveScopedEnsembleAction,
  createScopedEnsembleAction,
  reactivateScopedEnsembleAction,
  reorderScopedEnsembleAction,
  updateScopedEnsembleMetadataAction,
} from "@/lib/actions/scoped-admin-control-plane";
import { initialEnsembleManagementActionState } from "@/lib/actions/ensemble-management-action-state";
import type { ManagedEnsemble } from "@/lib/ensemble/management";
import { buildEnsembleSettingsPath } from "@/lib/access/ensemble-route";

const inputClass =
  "min-h-11 w-full rounded-lg border border-[var(--workspace-border-strong)] bg-[var(--workspace-surface)] px-3 text-sm text-[var(--workspace-text)] outline-none focus:border-[var(--workspace-focus)] focus:ring-2 focus:ring-[var(--workspace-focus)]/20";
const primaryButtonClass =
  "min-h-11 rounded-lg bg-[var(--workspace-accent)] px-4 py-2 text-sm font-semibold text-[var(--workspace-on-accent)] disabled:opacity-50";
const secondaryButtonClass =
  "min-h-11 rounded-lg border border-[var(--workspace-border-strong)] px-2 py-2 text-sm font-semibold text-[var(--workspace-text)] disabled:opacity-50 sm:px-3";

export function EnsembleManagementControls({
  ensembles,
  newEnsembleId,
  organizationId,
}: {
  ensembles: readonly ManagedEnsemble[];
  newEnsembleId: string;
  organizationId: string;
}) {
  const t = useTranslations("ensembleManagement");
  const active = ensembles.filter((ensemble) => ensemble.status === "active");
  const archived = ensembles.filter((ensemble) => ensemble.status === "archived");

  return (
    <div className="space-y-6">
      <CreateEnsembleForm ensembleId={newEnsembleId} />
      <EnsembleSection
        activeCount={active.length}
        ensembles={active}
        organizationId={organizationId}
        title={t("activeTitle")}
      />
      <EnsembleSection
        activeCount={active.length}
        ensembles={archived}
        organizationId={organizationId}
        title={t("archivedTitle")}
      />
    </div>
  );
}

function CreateEnsembleForm({ ensembleId }: { ensembleId: string }) {
  const t = useTranslations("ensembleManagement");
  const action = useScopedAdminAction(createScopedEnsembleAction);
  const [state, formAction, pending] = useActionState(
    action,
    initialEnsembleManagementActionState,
  );
  const feedbackId = useId();

  return (
    <WorkspaceModule>
      <WorkspaceModuleHeader icon="music" title={t("createTitle")} />
      <form action={formAction} className="space-y-4">
        <input name="ensemble_id" type="hidden" value={ensembleId} />
        <div className="grid gap-4 sm:grid-cols-2">
          <NameField feedbackId={feedbackId} name="name" required />
          <NameField feedbackId={feedbackId} name="short_name" />
        </div>
        <p className="text-xs leading-5 text-[var(--workspace-text-muted)]">
          {t("emptyInitialState")}
        </p>
        <ActionFeedback id={feedbackId} state={state} />
        <button className={primaryButtonClass} disabled={pending} type="submit">
          {pending ? t("creating") : t("create")}
        </button>
      </form>
    </WorkspaceModule>
  );
}

function EnsembleSection({
  activeCount,
  ensembles,
  organizationId,
  title,
}: {
  activeCount: number;
  ensembles: readonly ManagedEnsemble[];
  organizationId: string;
  title: string;
}) {
  const t = useTranslations("ensembleManagement");
  return (
    <WorkspaceModule>
      <WorkspaceModuleHeader
        label={t("count", { count: ensembles.length })}
        title={title}
      />
      {ensembles.length === 0 ? (
        <WorkspaceEmptyState icon="music">{t("empty")}</WorkspaceEmptyState>
      ) : (
        <ul className="space-y-4">
          {ensembles.map((ensemble, index) => (
            <EnsembleRow
              activeCount={activeCount}
              canMoveDown={index < ensembles.length - 1}
              canMoveUp={index > 0}
              ensemble={ensemble}
              key={ensemble.id}
              organizationId={organizationId}
            />
          ))}
        </ul>
      )}
    </WorkspaceModule>
  );
}

function EnsembleRow({
  activeCount,
  canMoveDown,
  canMoveUp,
  ensemble,
  organizationId,
}: {
  activeCount: number;
  canMoveDown: boolean;
  canMoveUp: boolean;
  ensemble: ManagedEnsemble;
  organizationId: string;
}) {
  const t = useTranslations("ensembleManagement");
  const update = useScopedAdminAction(updateScopedEnsembleMetadataAction);
  const archive = useScopedAdminAction(archiveScopedEnsembleAction);
  const reactivate = useScopedAdminAction(reactivateScopedEnsembleAction);
  const reorder = useScopedAdminAction(reorderScopedEnsembleAction);
  const [updateState, updateAction, updatePending] = useActionState(
    update,
    initialEnsembleManagementActionState,
  );
  const [lifecycleState, lifecycleAction, lifecyclePending] = useActionState(
    ensemble.status === "active" ? archive : reactivate,
    initialEnsembleManagementActionState,
  );
  const [reorderState, reorderAction, reorderPending] = useActionState(
    reorder,
    initialEnsembleManagementActionState,
  );
  const feedbackId = useId();
  const settingsHref = buildEnsembleSettingsPath(
    organizationId,
    ensemble.id,
  );
  const archiveDisabled = ensemble.status === "active" && activeCount <= 1;

  return (
    <li className="rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface-muted)] p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-bold text-[var(--workspace-text)]">
              {ensemble.name}
            </h3>
            <WorkspaceStatusChip tone={ensemble.status === "active" ? "success" : "neutral"}>
              {t(`status.${ensemble.status}`)}
            </WorkspaceStatusChip>
          </div>
        </div>
        {ensemble.status === "active" ? (
          <Link className={secondaryButtonClass} href={settingsHref}>
            {t("ensembleSettings")}
          </Link>
        ) : null}
      </div>

      <form action={updateAction} className="mt-4 space-y-3">
        <input name="ensemble_id" type="hidden" value={ensemble.id} />
        <div className="grid gap-3 sm:grid-cols-2">
          <NameField
            defaultValue={ensemble.name}
            feedbackId={feedbackId}
            name="name"
            required
          />
          <NameField
            defaultValue={ensemble.shortName ?? ""}
            feedbackId={feedbackId}
            name="short_name"
          />
        </div>
        <ActionFeedback id={feedbackId} state={updateState} />
        <button className={secondaryButtonClass} disabled={updatePending} type="submit">
          {updatePending ? t("saving") : t("save")}
        </button>
      </form>

      <div className="mt-4 flex flex-wrap gap-2 border-t border-[var(--workspace-border)] pt-4">
        <form action={reorderAction}>
          <input name="ensemble_id" type="hidden" value={ensemble.id} />
          <input name="status" type="hidden" value={ensemble.status} />
          <button
            aria-label={t("moveUpLabel", { name: ensemble.name })}
            className={secondaryButtonClass}
            disabled={!canMoveUp || reorderPending}
            name="direction"
            type="submit"
            value="up"
          >
            {t("moveUp")}
          </button>
        </form>
        <form action={reorderAction}>
          <input name="ensemble_id" type="hidden" value={ensemble.id} />
          <input name="status" type="hidden" value={ensemble.status} />
          <button
            aria-label={t("moveDownLabel", { name: ensemble.name })}
            className={secondaryButtonClass}
            disabled={!canMoveDown || reorderPending}
            name="direction"
            type="submit"
            value="down"
          >
            {t("moveDown")}
          </button>
        </form>
        <form action={lifecycleAction}>
          <input name="ensemble_id" type="hidden" value={ensemble.id} />
          <button
            className={secondaryButtonClass}
            disabled={archiveDisabled || lifecyclePending}
            type="submit"
          >
            {lifecyclePending
              ? t("saving")
              : t(ensemble.status === "active" ? "archive" : "reactivate")}
          </button>
        </form>
      </div>
      {archiveDisabled ? (
        <p className="mt-2 text-xs leading-5 text-[var(--workspace-warning)]">
          {t("lastActiveHint")}
        </p>
      ) : null}
      <ActionFeedback state={lifecycleState} />
      <ActionFeedback state={reorderState} />
    </li>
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
  const t = useTranslations("ensembleManagement");
  return (
    <label className="grid gap-1.5 text-sm font-semibold">
      <span>{t(name === "name" ? "name" : "shortName")}</span>
      <input
        aria-describedby={feedbackId}
        className={inputClass}
        defaultValue={defaultValue}
        maxLength={name === "name" ? 120 : 60}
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
  state: typeof initialEnsembleManagementActionState;
}) {
  const t = useTranslations("ensembleManagement");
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

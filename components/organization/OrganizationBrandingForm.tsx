"use client";

import { useActionState, useEffect, useId, useState } from "react";
import { useTranslations } from "next-intl";
import {
  initialOrganizationLogoActionState,
  initialOrganizationMetadataActionState,
} from "@/lib/actions/organization-settings-action-state";
import { useScopedAdminAction } from "@/components/admin/ScopedAdminMutationProvider";
import { OrganizationLogo } from "@/components/organization/OrganizationLogo";
import {
  saveScopedOrganizationLogoAction,
  saveScopedOrganizationMetadataAction,
} from "@/lib/actions/scoped-admin-control-plane";
import { ORGANIZATION_LOGO_MAX_BYTES } from "@/lib/organization/constants";

const inputClass =
  "mt-2 min-h-12 w-full rounded-lg border border-[var(--workspace-border-strong)] bg-[var(--workspace-surface)] px-4 text-base text-[var(--workspace-text)] outline-none focus:border-[var(--workspace-focus)] focus:ring-2 focus:ring-[var(--workspace-focus)]/20";

type OrganizationPresentation = {
  hasLogo: boolean;
  logoUrl: string | null;
  name: string;
  shortName: string | null;
};

export function OrganizationBrandingForm({
  organization,
}: {
  organization: OrganizationPresentation;
}) {
  return (
    <div className="space-y-6">
      <OrganizationMetadataForm organization={organization} />
      <OrganizationLogoForm organization={organization} />
    </div>
  );
}

function OrganizationMetadataForm({
  organization,
}: {
  organization: OrganizationPresentation;
}) {
  const t = useTranslations("organizationSettings");
  const saveAction = useScopedAdminAction(
    saveScopedOrganizationMetadataAction,
  );
  const [state, formAction, pending] = useActionState(
    saveAction,
    initialOrganizationMetadataActionState,
  );
  const feedbackId = useId();
  const message = state.messageKey ? t(`messages.${state.messageKey}`) : null;
  const errorDescription = state.status === "error" ? feedbackId : undefined;

  return (
    <form
      action={formAction}
      className="space-y-4 rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-4 shadow-[var(--workspace-shadow)] sm:p-5"
    >
      <div>
        <h2 className="font-bold text-[var(--workspace-text)]">
          {t("general")}
        </h2>
        <p className="mt-1 text-sm leading-6 text-[var(--workspace-text-muted)]">
          {t("generalDescription")}
        </p>
      </div>
      <label className="block">
        <span className="text-sm font-semibold text-[var(--workspace-text)]">
          {t("choirName")}
        </span>
        <input
          aria-describedby={errorDescription}
          aria-invalid={state.status === "error"}
          className={inputClass}
          defaultValue={organization.name}
          maxLength={120}
          name="organization_name"
          required
        />
      </label>
      <label className="block">
        <span className="text-sm font-semibold text-[var(--workspace-text)]">
          {t("shortName")}
        </span>
        <input
          aria-describedby={errorDescription}
          aria-invalid={state.status === "error"}
          className={inputClass}
          defaultValue={organization.shortName ?? ""}
          maxLength={60}
          name="organization_short_name"
        />
        <span className="mt-1 block text-xs leading-5 text-[var(--workspace-text-muted)]">
          {t("shortNameHint")}
        </span>
      </label>

      <SettingsFeedback id={feedbackId} message={message} status={state.status} />

      <button
        className="min-h-11 rounded-lg bg-[var(--workspace-accent)] px-5 py-2 text-sm font-semibold text-[var(--workspace-on-accent)] disabled:opacity-60"
        disabled={pending}
        type="submit"
      >
        {pending ? t("saving") : t("saveChanges")}
      </button>
    </form>
  );
}

function OrganizationLogoForm({
  organization,
}: {
  organization: OrganizationPresentation;
}) {
  const t = useTranslations("organizationSettings");
  const branding = useTranslations("organizationBranding");
  const saveAction = useScopedAdminAction(saveScopedOrganizationLogoAction);
  const [state, formAction, pending] = useActionState(
    saveAction,
    initialOrganizationLogoActionState,
  );
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const feedbackId = useId();
  const message = state.messageKey ? t(`messages.${state.messageKey}`) : null;
  const visiblePreviewUrl = state.status === "success" ? null : previewUrl;

  useEffect(
    () => () => {
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
      }
    },
    [previewUrl],
  );

  function updatePreview(file: File | undefined) {
    setPreviewUrl((currentUrl) => {
      if (currentUrl) {
        URL.revokeObjectURL(currentUrl);
      }

      return file ? URL.createObjectURL(file) : null;
    });
  }

  return (
    <form
      action={formAction}
      className="space-y-4 rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-4 shadow-[var(--workspace-shadow)] sm:p-5"
    >
      <div>
        <h2 className="font-bold text-[var(--workspace-text)]">
          {t("branding")}
        </h2>
        <p className="mt-1 text-sm leading-6 text-[var(--workspace-text-muted)]">
          {t("brandingDescription")}
        </p>
      </div>
      <div className="flex items-center gap-4 rounded-xl bg-[var(--workspace-surface-muted)] p-4">
        <OrganizationLogo
          alt={branding("logoAlt", {
            organizationName: organization.name,
          })}
          logoUrl={visiblePreviewUrl ?? organization.logoUrl}
          name={organization.name}
          size="lg"
        />
        <div>
          <p className="font-semibold text-[var(--workspace-text)]">
            {t("logoPreview")}
          </p>
          <p className="mt-1 text-xs leading-5 text-[var(--workspace-text-muted)]">
            {t("fallbackHint")}
          </p>
        </div>
      </div>
      <label className="block">
        <span className="text-sm font-semibold text-[var(--workspace-text)]">
          {organization.hasLogo ? t("replaceLogo") : t("uploadLogo")}
        </span>
        <input
          accept="image/png,image/jpeg,image/webp"
          aria-describedby={state.status === "error" ? feedbackId : undefined}
          aria-invalid={state.status === "error"}
          className={`${inputClass} file:mr-3 file:rounded-md file:border-0 file:bg-[var(--workspace-accent-soft)] file:px-3 file:py-2 file:font-semibold file:text-[var(--workspace-accent-text)]`}
          name="logo"
          onChange={(event) => updatePreview(event.target.files?.[0])}
          type="file"
        />
        <span className="mt-1 block text-xs leading-5 text-[var(--workspace-text-muted)]">
          {t("logoHint", {
            maxSizeMb: ORGANIZATION_LOGO_MAX_BYTES / 1024 / 1024,
          })}
        </span>
      </label>

      <SettingsFeedback id={feedbackId} message={message} status={state.status} />

      <div className="flex flex-wrap gap-3">
        <button
          className="min-h-11 rounded-lg bg-[var(--workspace-accent)] px-5 py-2 text-sm font-semibold text-[var(--workspace-on-accent)] disabled:opacity-60"
          disabled={pending}
          name="intent"
          type="submit"
          value="upload_logo"
        >
          {pending ? t("saving") : t("saveLogo")}
        </button>
        <button
          className="min-h-11 rounded-lg border border-[var(--workspace-border-strong)] px-5 py-2 text-sm font-semibold text-[var(--workspace-text)] disabled:opacity-60"
          disabled={pending || !organization.hasLogo}
          name="intent"
          type="submit"
          value="remove_logo"
        >
          {t("removeLogo")}
        </button>
      </div>
    </form>
  );
}

function SettingsFeedback({
  id,
  message,
  status,
}: {
  id: string;
  message: string | null;
  status: "idle" | "success" | "error";
}) {
  return message ? (
    <p
      className={`rounded-lg border px-4 py-3 text-sm ${
        status === "success"
          ? "border-[var(--workspace-success-border)] bg-[var(--workspace-success-soft)] text-[var(--workspace-success)]"
          : "border-[var(--warning-border)] bg-[var(--workspace-warning-soft)] text-[var(--workspace-warning)]"
      }`}
      id={id}
      role={status === "error" ? "alert" : "status"}
    >
      {message}
    </p>
  ) : null;
}

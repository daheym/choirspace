"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { OrganizationBrandingForm } from "@/components/organization/OrganizationBrandingForm";

type OrganizationSettingsControlsProps = {
  organization: {
    hasLogo: boolean;
    logoUrl: string | null;
    name: string;
    shortName: string | null;
  };
};

export function OrganizationSettingsControls({
  organization,
}: OrganizationSettingsControlsProps) {
  const t = useTranslations("organizationSettings");
  const [controlsEnabled, setControlsEnabled] = useState(false);
  const [confirmationOpen, setConfirmationOpen] = useState(false);
  const confirmationDialogRef = useRef<HTMLDialogElement>(null);
  const controlsSwitchRef = useRef<HTMLButtonElement>(null);
  const confirmationDescriptionId = useId();
  const confirmationTitleId = useId();

  useEffect(() => {
    const dialog = confirmationDialogRef.current;

    if (!dialog) {
      return;
    }

    if (confirmationOpen && !dialog.open) {
      dialog.showModal();
    } else if (!confirmationOpen && dialog.open) {
      dialog.close();
    }
  }, [confirmationOpen]);

  return (
    <div className="space-y-6">
      <section className="flex items-center justify-between gap-4 rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-4 shadow-[var(--workspace-shadow)] sm:p-5">
        <div>
          <h2 className="font-bold text-[var(--workspace-text)]">
            {t("enableControls")}
          </h2>
          <p className="mt-1 text-sm leading-6 text-[var(--workspace-text-muted)]">
            {t(
              controlsEnabled
                ? "controlsEnabledDescription"
                : "controlsDisabledDescription",
            )}
          </p>
        </div>
        <button
          aria-checked={controlsEnabled}
          aria-label={t("enableControls")}
          className={`relative h-7 w-12 shrink-0 rounded-full border p-0.5 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-[var(--workspace-focus)] focus-visible:ring-offset-2 ${
            controlsEnabled
              ? "border-[var(--workspace-accent)] bg-[var(--workspace-accent)]"
              : "border-[var(--workspace-border-strong)] bg-[var(--workspace-surface-muted)]"
          }`}
          onClick={() => {
            if (controlsEnabled) {
              setControlsEnabled(false);
            } else {
              setConfirmationOpen(true);
            }
          }}
          ref={controlsSwitchRef}
          role="switch"
          type="button"
        >
          <span
            aria-hidden="true"
            className={`block h-5 w-5 rounded-full shadow-sm transition-transform ${
              controlsEnabled
                ? "translate-x-5 bg-[var(--workspace-on-accent)]"
                : "translate-x-0 bg-[var(--workspace-text-muted)]"
            }`}
          />
        </button>
      </section>

      <fieldset
        className={`min-w-0 space-y-6 border-0 p-0 transition-opacity ${
          controlsEnabled ? "opacity-100" : "opacity-60"
        }`}
        disabled={!controlsEnabled}
        inert={!controlsEnabled}
      >
        <OrganizationBrandingForm organization={organization} />
      </fieldset>

      <dialog
        aria-describedby={confirmationDescriptionId}
        aria-labelledby={confirmationTitleId}
        className="m-auto w-[min(32rem,calc(100%-2rem))] rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-0 text-[var(--workspace-text)] shadow-2xl backdrop:bg-black/50"
        onCancel={() => setConfirmationOpen(false)}
        onClose={(event) => {
          setConfirmationOpen(false);
          // A queued close event can arrive after focus has moved into a field.
          const active = document.activeElement;
          if (!active || active === document.body || event.currentTarget.contains(active)) {
            controlsSwitchRef.current?.focus();
          }
        }}
        ref={confirmationDialogRef}
      >
        <div className="p-5 sm:p-6">
          <h2 className="text-lg font-bold" id={confirmationTitleId}>
            {t("confirmationTitle")}
          </h2>
          <p
            className="mt-2 text-sm leading-6 text-[var(--workspace-text-muted)]"
            id={confirmationDescriptionId}
          >
            {t("confirmationDescription")}
          </p>
          <div className="mt-6 flex flex-wrap justify-end gap-3">
            <button
              className="min-h-11 rounded-lg border border-[var(--workspace-border-strong)] px-5 py-2 text-sm font-semibold text-[var(--workspace-text)]"
              onClick={() => setConfirmationOpen(false)}
              type="button"
            >
              {t("cancel")}
            </button>
            <button
              autoFocus
              className="min-h-11 rounded-lg bg-[var(--workspace-accent)] px-5 py-2 text-sm font-semibold text-[var(--workspace-on-accent)]"
              onClick={() => {
                setControlsEnabled(true);
                setConfirmationOpen(false);
              }}
              type="button"
            >
              {t("continue")}
            </button>
          </div>
        </div>
      </dialog>
    </div>
  );
}

"use client";

import type { ReactNode } from "react";
import { useEffect, useId, useRef, useState } from "react";
import { useFormStatus } from "react-dom";

/**
 * A confirmation submit control for destructive forms.
 *
 * The confirmation button remains inside the caller's form, so the existing
 * server action receives the same FormData and remains the authority. The
 * dialog only adds an explicit review step and never performs the mutation.
 */
export function ConfirmationDialogSubmitButton({
  cancelLabel,
  children,
  className,
  confirmLabel,
  message,
  pendingLabel,
  title,
}: {
  cancelLabel: string;
  children: ReactNode;
  className: string;
  confirmLabel: string;
  message: ReactNode;
  pendingLabel: string;
  title: string;
}) {
  const { pending } = useFormStatus();
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  function closeDialog() {
    if (!pending) {
      setOpen(false);
    }
  }

  return (
    <>
      <button
        className={className}
        disabled={pending}
        ref={triggerRef}
        type="button"
        onClick={() => setOpen(true)}
      >
        {children}
      </button>
      <dialog
        aria-labelledby={titleId}
        className="w-[min(32rem,calc(100vw-2rem))] rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-0 text-[var(--workspace-text)] shadow-2xl backdrop:bg-slate-950/45"
        onCancel={(event) => {
          if (pending) event.preventDefault();
        }}
        onClose={(event) => {
          setOpen(false);
          // Keep the user's next focus target if it changed before close fired.
          const active = document.activeElement;
          if (!active || active === document.body || event.currentTarget.contains(active)) {
            triggerRef.current?.focus();
          }
        }}
        ref={dialogRef}
      >
        <div className="space-y-4 p-5">
          <div>
            <h2 className="text-base font-bold" id={titleId}>
              {title}
            </h2>
            <div className="mt-2 text-sm leading-6 text-[var(--workspace-text-muted)]">
              {message}
            </div>
          </div>
          <div className="flex flex-wrap justify-end gap-3">
            <button
              className="min-h-10 rounded-lg border border-[var(--workspace-border)] px-4 py-2 text-sm font-semibold text-[var(--workspace-text)] disabled:opacity-60"
              disabled={pending}
              type="button"
              onClick={closeDialog}
            >
              {cancelLabel}
            </button>
            <button
              className="min-h-10 rounded-lg bg-[var(--workspace-danger)] px-4 py-2 text-sm font-semibold text-[var(--workspace-on-accent)] disabled:opacity-60"
              disabled={pending}
              type="submit"
            >
              {pending ? pendingLabel : confirmLabel}
            </button>
          </div>
        </div>
      </dialog>
    </>
  );
}

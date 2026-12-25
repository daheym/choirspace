"use client";

import type { ReactNode } from "react";
import { useFormStatus } from "react-dom";

export function PendingSubmitButton({
  children,
  className,
  disabled = false,
  pendingLabel,
}: {
  children: ReactNode;
  className?: string;
  disabled?: boolean;
  pendingLabel: ReactNode;
}) {
  const { pending } = useFormStatus();

  return (
    <button
      aria-disabled={disabled || pending}
      className={className}
      disabled={disabled || pending}
      type="submit"
    >
      {pending ? pendingLabel : children}
    </button>
  );
}

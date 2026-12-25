"use client";

import type { ReactNode } from "react";
import { useFormStatus } from "react-dom";

export function ConfirmSubmitButton({
  children,
  className,
  disabled = false,
  message,
  pendingLabel,
}: {
  children: ReactNode;
  className?: string;
  disabled?: boolean;
  message: string;
  pendingLabel?: ReactNode;
}) {
  const { pending } = useFormStatus();
  return (
    <button
      className={className}
      disabled={disabled || pending}
      type="submit"
      onClick={(event) => {
        if (!disabled && !pending && !window.confirm(message)) {
          event.preventDefault();
        }
      }}
    >
      {pending && pendingLabel ? pendingLabel : children}
    </button>
  );
}

"use client";

import { useRef, useState } from "react";
import { clearChoirspacePwaStorage } from "@/lib/pwa-cleanup";

export function LogoutForm({
  action = "/logout",
  buttonClassName,
  children,
}: {
  action?: "/logout" | "/logout?recoveryInvalid=true";
  buttonClassName: string;
  children: React.ReactNode;
}) {
  const formRef = useRef<HTMLFormElement | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  return (
    <form
      action={action}
      method="post"
      onSubmit={(event) => {
        if (isSubmitting) {
          return;
        }

        event.preventDefault();
        setIsSubmitting(true);

        void clearChoirspacePwaStorage().finally(() => {
          formRef.current?.submit();
        });
      }}
      ref={formRef}
    >
      <button className={buttonClassName} disabled={isSubmitting} type="submit">
        {children}
      </button>
    </form>
  );
}

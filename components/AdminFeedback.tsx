"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import {
  adminFeedbackErrorKeys,
  adminFeedbackInfoKeys,
  adminFeedbackMessages,
  type AdminFeedbackKey,
} from "@/lib/admin-feedback";

type InlineFeedback = {
  message: string;
  tone: "success" | "error" | "info";
};

export function AdminFeedbackNotice() {
  const t = useTranslations("admin.feedback");
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const searchParamsText = searchParams.toString();
  const feedback = searchParams.get("feedback");
  const feedbackKey = isAdminFeedbackKey(feedback) ? feedback : null;
  const message = feedbackKey
    ? t(adminFeedbackMessages[feedbackKey])
    : null;

  useEffect(() => {
    if (!message) {
      return;
    }

    const timeoutId = window.setTimeout(() => {
      const nextParams = new URLSearchParams(searchParamsText);
      nextParams.delete("feedback");
      const query = nextParams.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, {
        scroll: false,
      });
    }, 5000);

    return () => window.clearTimeout(timeoutId);
  }, [message, pathname, router, searchParamsText]);

  if (!message) {
    return null;
  }

  return (
    <AdminInlineFeedback
      feedback={{
        message,
        tone: feedbackKey && adminFeedbackErrorKeys.has(feedbackKey)
          ? "error"
          : feedbackKey && adminFeedbackInfoKeys.has(feedbackKey)
            ? "info"
            : "success",
      }}
    />
  );
}

export function useAdminActionFeedback() {
  const router = useRouter();
  const [feedback, setFeedback] = useState<InlineFeedback | null>(null);
  const [saving, setSaving] = useState(false);

  async function runWithFeedback<Result>(
    action: (formData: FormData) => Promise<Result>,
    formData: FormData,
    successMessage: string,
    refresh = true,
  ) {
    setFeedback(null);
    setSaving(true);

    try {
      const result = await action(formData);
      setFeedback({ message: successMessage, tone: "success" });
      if (refresh) router.refresh();
      return result;
    } catch (error) {
      setFeedback({
        message: error instanceof Error ? error.message : "The action could not be completed.",
        tone: "error",
      });
      return null;
    } finally {
      setSaving(false);
    }
  }

  return { feedback, saving, runWithFeedback };
}

export function AdminInlineFeedback({
  feedback,
}: {
  feedback: InlineFeedback;
}) {
  const classes =
    feedback.tone === "error"
      ? "border-red-200 bg-red-50 text-red-900"
      : feedback.tone === "info"
        ? "border-sky-200 bg-sky-50 text-sky-900"
        : "border-emerald-200 bg-emerald-50 text-emerald-900";

  return (
    <p
      aria-live="polite"
      className={`rounded-lg border px-4 py-3 text-sm font-semibold ${classes}`}
    >
      {feedback.message}
    </p>
  );
}

function isAdminFeedbackKey(value: string | null): value is AdminFeedbackKey {
  return Boolean(value && value in adminFeedbackMessages);
}

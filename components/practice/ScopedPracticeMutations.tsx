"use client";

import { useCallback, useState, useTransition } from "react";
import {
  MeaningfulActivityBehaviorLink,
  MeaningfulActivityEffect,
  recordActivityWithOneOnlineRetry,
  type ActivityRecordResult,
  type MeaningfulActivity,
} from "@/components/MeaningfulActivityBehavior";
import {
  recordScopedPracticeActivityAction,
  type ScopedPracticeActivity,
} from "@/lib/actions/scoped-practice";
import type { ComponentProps } from "react";

type ScopedPracticeActivityProps = Readonly<{
  activity: ScopedPracticeActivity;
  ensembleId: string;
  organizationId: string;
}>;

export function ScopedPracticeActivityTracker({
  activity,
  ensembleId,
  organizationId,
}: ScopedPracticeActivityProps) {
  const recordActivity = useScopedPracticeActivityRecorder(
    organizationId,
    ensembleId,
  );

  return (
    <MeaningfulActivityEffect
      activity={activity}
      recordActivity={recordActivity}
    />
  );
}

export function ScopedPracticeActivityLink({
  activity,
  ensembleId,
  organizationId,
  ...props
}: ScopedPracticeActivityProps &
  Omit<
    ComponentProps<typeof MeaningfulActivityBehaviorLink>,
    "activity" | "recordActivity"
  >) {
  const recordActivity = useScopedPracticeActivityRecorder(
    organizationId,
    ensembleId,
  );

  return (
    <MeaningfulActivityBehaviorLink
      {...props}
      activity={activity}
      recordActivity={recordActivity}
    />
  );
}

export function ScopedPracticeCompletionButton({
  assignmentId,
  completed: initialCompleted,
  doneLabel,
  ensembleId,
  errorLabel,
  markDoneLabel,
  organizationId,
  pendingLabel,
}: Readonly<{
  assignmentId: string;
  completed: boolean;
  doneLabel: string;
  ensembleId: string;
  errorLabel: string;
  markDoneLabel: string;
  organizationId: string;
  pendingLabel: string;
}>) {
  const [completed, setCompleted] = useState(initialCompleted);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  if (completed) {
    return (
      <span className="inline-flex min-h-10 items-center rounded-lg bg-teal-50 px-3 py-2 text-sm font-semibold text-teal-800">
        {doneLabel}
      </span>
    );
  }

  return (
    <div className="space-y-2">
      <button
        aria-busy={isPending}
        aria-describedby={
          error ? `practice-completion-error-${assignmentId}` : undefined
        }
        className="min-h-10 rounded-lg border border-teal-700 px-3 py-2 text-sm font-semibold text-teal-800 disabled:cursor-wait disabled:opacity-60"
        disabled={isPending}
        onClick={() => {
          setError(null);
          startTransition(async () => {
            let result;
            try {
              const response = await fetch(
                `/api/o/${encodeURIComponent(organizationId)}/e/${encodeURIComponent(ensembleId)}/practice/assignments/${encodeURIComponent(assignmentId)}/complete`,
                { method: "POST", credentials: "same-origin", cache: "no-store" },
              );
              result = await response.json();
              if (!response.ok) {
                setError(errorLabel);
                return;
              }
            } catch {
              setError(errorLabel);
              return;
            }

            if (result?.ok !== true) {
              setError(errorLabel);
              return;
            }

            setCompleted(true);
          });
        }}
        type="button"
      >
        {isPending ? pendingLabel : markDoneLabel}
      </button>
      {error ? (
        <p
          aria-live="assertive"
          className="text-sm text-red-700"
          id={`practice-completion-error-${assignmentId}`}
          role="alert"
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}

function useScopedPracticeActivityRecorder(
  organizationId: string,
  ensembleId: string,
) {
  return useCallback(
    async (activity: MeaningfulActivity): Promise<ActivityRecordResult> => {
      const parsedActivity = toScopedPracticeActivity(activity);
      if (!parsedActivity) {
        return { error: "Invalid scoped Practice activity." };
      }

      return recordActivityWithOneOnlineRetry(
        () =>
          recordScopedPracticeActivityAction(
            organizationId,
            ensembleId,
            parsedActivity,
          ),
        "Practice activity could not be recorded.",
      );
    },
    [ensembleId, organizationId],
  );
}

function toScopedPracticeActivity(
  activity: MeaningfulActivity,
): ScopedPracticeActivity | null {
  if (
    activity.activityType === "assignment_opened" &&
    activity.resourceType === "practice_assignment" &&
    activity.resourceId
  ) {
    return {
      activityType: activity.activityType,
      resourceType: activity.resourceType,
      resourceId: activity.resourceId,
    };
  }

  if (
    activity.activityType === "practice_notes_viewed" &&
    (activity.resourceType === "practice_notes" ||
      activity.resourceType === "rehearsal_notes") &&
    activity.resourceId
  ) {
    return {
      activityType: activity.activityType,
      resourceType: activity.resourceType,
      resourceId: activity.resourceId,
    };
  }

  return null;
}

"use client";

import { useState, useTransition } from "react";
import { assertClientMutationAllowedAction } from "@/lib/actions/write-freeze";
import { createClient } from "@/lib/supabase/client";

type AssignmentCompletionButtonProps = {
  assignmentId: string;
  ensembleId: string;
  completed: boolean;
  doneLabel: string;
  markDoneLabel: string;
};

export function AssignmentCompletionButton({
  assignmentId,
  ensembleId,
  completed: initialCompleted,
  doneLabel,
  markDoneLabel,
}: AssignmentCompletionButtonProps) {
  const [completed, setCompleted] = useState(initialCompleted);
  const [isPending, startTransition] = useTransition();

  if (completed) {
    return (
      <span className="inline-flex min-h-10 items-center rounded-lg bg-teal-50 px-3 py-2 text-sm font-semibold text-teal-800">
        {doneLabel}
      </span>
    );
  }

  return (
    <button
      className="min-h-10 rounded-lg border border-teal-700 px-3 py-2 text-sm font-semibold text-teal-800 disabled:cursor-wait disabled:opacity-60"
      disabled={isPending}
      onClick={() => {
        startTransition(async () => {
          await assertClientMutationAllowedAction();
          const { error } = await createClient().rpc("complete_practice_assignment", {
            target_ensemble_id: ensembleId,
            target_assignment_id: assignmentId,
          });

          if (!error) {
            setCompleted(true);
          }
        });
      }}
      type="button"
    >
      {markDoneLabel}
    </button>
  );
}

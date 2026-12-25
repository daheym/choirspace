"use server";

import type { RehearsalWrapUpModel } from "@/lib/rehearsal-wrap-up";
import { taskRangePayload } from "@/lib/practice/task";
import { revalidatePath } from "next/cache";
import { runCanonicalEnsembleAdminMutation } from "@/lib/actions/admin-mutation-context";
import {
  validateRehearsalWrapUpDraft,
  type RehearsalWrapUpDraft,
  type RehearsalWrapUpValidationError,
} from "@/lib/rehearsal-wrap-up-core";
import {
  buildEnsembleAdminRehearsalsPath,
  buildEnsembleRehearsalsPath,
  buildEnsembleScopedPath,
} from "@/lib/access/ensemble-route";

export type SaveRehearsalWrapUpResult = Readonly<
  | { ok: true }
  | {
      ok: false;
      error: RehearsalWrapUpValidationError | "publish_failed" | "stale";
    }
>;

export async function saveRehearsalWrapUpAction(
  organizationId: string,
  ensembleId: string,
  rehearsalId: string,
  input: RehearsalWrapUpDraft,
  revision: RehearsalWrapUpModel["revision"],
  confirmedRemovals: string[],
  unchanged: string[],
): Promise<SaveRehearsalWrapUpResult> {
  const parsed = validateRehearsalWrapUpDraft(input);
  if (!parsed.ok) return parsed;

  return runCanonicalEnsembleAdminMutation(
    organizationId,
    ensembleId,
    async (context) => {
      const { data, error } = await context.supabase.rpc(
        "save_rehearsal_wrap_up_details",
        {
          target_notes: {
            revision,
            confirmedRemovals,
            privateNotes: parsed.value.privateNotes,
            workedOnNotes: parsed.value.workedOnNotes,
            correctionNotes: parsed.value.correctionNotes,
            homeworkNotes: parsed.value.homeworkNotes,
            pieceNotes: { ...parsed.value.pieceNotes },
          },
          target_attendance: parsed.value.attendance.map((row) => ({ ...row })),
          target_archive_summary: parsed.value.summary || null,
          target_assignments: parsed.value.assignments.map((assignment) => ({
            ...assignment,
            keepExisting: unchanged.includes(assignment.id),
            voiceGroupIds: [...assignment.voiceGroupIds],
            ...(assignment.taskRange ? { taskRange: { ...assignment.taskRange, range: taskRangePayload(assignment.taskRange) } } : {}),
          })),
          target_ensemble_id: context.ensembleId,
          target_piece_ids: [...parsed.value.pieceIds],
          target_rehearsal_id: rehearsalId,
          target_sections: parsed.value.sections.map((section) => ({
            ...section,
          })),
        },
      );

      if (error || !data) {
        console.error("Failed to publish guided Rehearsal wrap-up.", {
          code: error?.code,
          message: error?.message,
          rehearsalId,
        });
        return { ok: false, error: error?.code === "40001" ? "stale" : "publish_failed" };
      }

      revalidatePath(
        buildEnsembleAdminRehearsalsPath(
          context.organizationId,
          context.ensembleId,
          [rehearsalId],
        ),
      );
      revalidatePath(
        buildEnsembleAdminRehearsalsPath(
          context.organizationId,
          context.ensembleId,
          [rehearsalId, "wrap-up"],
        ),
      );
      revalidatePath(
        buildEnsembleRehearsalsPath(
          context.organizationId,
          context.ensembleId,
          [rehearsalId],
        ),
      );
      revalidatePath(
        buildEnsembleRehearsalsPath(
          context.organizationId,
          context.ensembleId,
          ["archive"],
        ),
      );
      revalidatePath(
        buildEnsembleScopedPath(context.organizationId, context.ensembleId, [
          "practice",
        ]),
      );

      return { ok: true };
    },
  );
}

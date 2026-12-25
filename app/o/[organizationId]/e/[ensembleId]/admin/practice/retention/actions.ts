"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { runCanonicalEnsembleAdminMutation } from "@/lib/actions/admin-mutation-context";
import { parseAssignmentCleanupDays, parseAssignmentRetentionPolicy } from "@/lib/practice/assignment-retention";
import { buildEnsembleAdminPracticePath, buildEnsembleScopedPath } from "@/lib/access/ensemble-route";
import { buildOrganizationScopedPath } from "@/lib/access/organization-route";

export async function saveAssignmentRetentionPolicy(organizationId: string, ensembleId: string, formData: FormData) {
  const result = await runCanonicalEnsembleAdminMutation(organizationId, ensembleId, async context => {
    const policy = parseAssignmentRetentionPolicy(Object.fromEntries(formData));
    if (!policy) return "invalid";
    const cleanupEnabled = formData.get("confirm_auto_delete") === "on";
    const deleteAfterDays = cleanupEnabled ? parseAssignmentCleanupDays(formData.get("delete_after_days"), policy.member_visible_days) : null;
    if (cleanupEnabled && deleteAfterDays === null) return "invalidCleanup";
    const { error } = await context.supabase.from("practice_assignment_retention_policy").upsert({
      ensemble_id: context.ensembleId, ...policy, delete_after_days: deleteAfterDays,
    }, { onConflict: "ensemble_id" });
    if (error) return "failed";
    revalidatePath(buildEnsembleScopedPath(context.organizationId, context.ensembleId), "layout");
    revalidatePath(buildOrganizationScopedPath(context.organizationId));
    return "saved";
  });
  redirect(buildEnsembleAdminPracticePath(organizationId, ensembleId, ["retention"], new URLSearchParams({ result })));
}

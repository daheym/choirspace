import "server-only";
import type { PracticeReadContext } from "./read-model";
import { DEFAULT_ASSIGNMENT_RETENTION, type AssignmentRetentionPolicy } from "./assignment-retention";

type RetentionContext = Pick<PracticeReadContext, "supabase" | "choirContext" | "ensembleId">;

export async function loadAssignmentRetentionPolicy(context: RetentionContext) {
  const { data, error } = await context.supabase.from("practice_assignment_retention_policy")
    .select("member_visible_days, completed_visible_days, guided_practice_days, delete_after_days")
    .eq("ensemble_id", context.ensembleId).maybeSingle();
  if (error) throw error;
  return data ?? { ...DEFAULT_ASSIGNMENT_RETENTION, delete_after_days: null };
}

export async function loadAssignmentRetentionPreview(context: RetentionContext, policy: AssignmentRetentionPolicy & { delete_after_days: number | null }) {
  const now = Date.now();
  async function count(days: number, activeOnly: boolean) {
    let query = context.supabase.from("practice_assignments").select("id", { count: "exact", head: true }).eq("ensemble_id", context.ensembleId)
      .lte("due_at", new Date(now - days * 86_400_000).toISOString());
    if (activeOnly) query = query.eq("is_active", true);
    const result = await query;
    if (result.error) throw result.error;
    return result.count ?? 0;
  }
  const [member, guided, deletion] = await Promise.all([
    count(policy.member_visible_days, true), count(policy.guided_practice_days, true),
    policy.delete_after_days === null ? Promise.resolve(null) : count(policy.delete_after_days, false),
  ]);
  return { member_visible_days: member, guided_practice_days: guided, deletion };
}

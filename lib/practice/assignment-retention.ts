export const DEFAULT_ASSIGNMENT_RETENTION = {
  member_visible_days: 30,
  completed_visible_days: 0,
  guided_practice_days: 7,
} as const;

export type AssignmentRetentionPolicy = {
  member_visible_days: number;
  completed_visible_days: number;
  guided_practice_days: number;
};

export function parseAssignmentRetentionPolicy(value: Record<string, unknown>): AssignmentRetentionPolicy | null {
  const days = (key: keyof AssignmentRetentionPolicy) => {
    const raw = value[key];
    if (typeof raw !== "number" && (typeof raw !== "string" || !/^\d+$/.test(raw))) return NaN;
    return Number(raw);
  };
  const policy = {
    member_visible_days: days("member_visible_days"),
    completed_visible_days: days("completed_visible_days"),
    guided_practice_days: days("guided_practice_days"),
  };
  return Object.values(policy).every(days => Number.isInteger(days) && days >= 0 && days <= 3650)
    && policy.completed_visible_days <= policy.member_visible_days
    && policy.guided_practice_days <= policy.member_visible_days ? policy : null;
}

export function isAssignmentWithinRetention(
  dueAt: string | null | undefined,
  days: number,
  now = Date.now(),
) {
  if (!dueAt) return true;
  const deadline = Date.parse(dueAt);
  return Number.isFinite(deadline) && now < deadline + days * 86_400_000;
}

export function parseAssignmentCleanupDays(value: unknown, memberVisibleDays: number): number | null {
  if (typeof value !== "string" || !/^\d+$/.test(value)) return null;
  const days = Number(value);
  return Number.isInteger(days) && days >= Math.max(1, memberVisibleDays) && days <= 3650 ? days : null;
}

export function filterRetainedAssignments<T extends { id: string; due_at?: string | null }>(
  assignments: readonly T[],
  activity: readonly { resource_id: string; completed_at: string | null }[],
  policy: AssignmentRetentionPolicy,
  { guided = false, now = Date.now() }: { guided?: boolean; now?: number } = {},
) {
  const completed = new Set(activity.filter(row => row.completed_at).map(row => row.resource_id));
  return assignments.filter(assignment =>
    isAssignmentWithinRetention(assignment.due_at,
      completed.has(assignment.id) ? policy.completed_visible_days : policy.member_visible_days, now)
    && (!guided || isAssignmentWithinRetention(assignment.due_at, policy.guided_practice_days, now)));
}

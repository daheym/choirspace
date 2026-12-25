import type { PracticeReadContext } from "./read-model";

// Durable marks can outnumber a single PostgREST response. Limit them to the
// requested ensemble and read complete pages in primary-key order.
export async function assignmentCompletions(
  supabase: PracticeReadContext["supabase"],
  ensembleId: string,
  userId?: string,
) {
  const rows: { user_id: string; resource_id: string; completed_at: string }[] = [];
  const pageSize = 500;
  let expected: number | undefined;
  do {
    const query = supabase.from("practice_assignment_completions")
      .select("user_id, resource_id, completed_at, practice_assignments!inner(ensemble_id)", { count: "exact" })
      .eq("practice_assignments.ensemble_id", ensembleId)
      .order("user_id").order("resource_id")
      .range(rows.length, rows.length + pageSize - 1);
    const { data, count, error } = await (userId ? query.eq("user_id", userId) : query);
    if (error) return { error, data: null };
    if (count === null || (expected !== undefined && count !== expected) ||
        !data || (!data.length && count > rows.length)) {
      throw new Error("Assignment completion list changed during loading");
    }
    expected = count;
    for (const { user_id, resource_id, completed_at } of data) {
      rows.push({ user_id, resource_id, completed_at });
    }
  } while (rows.length < expected);
  return { data: rows, error: null };
}

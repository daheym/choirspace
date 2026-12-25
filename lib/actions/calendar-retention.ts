"use server";

import { revalidatePath as nextRevalidatePath } from "next/cache";
import { redirect as nextRedirect } from "next/navigation";
import {
  parseRetentionDate,
  validateRetentionPolicyDates,
} from "@/lib/calendar-retention";
import {
  requireAdminMutationContext as requireAdmin,
  resolveAdminMutationPath,
} from "@/lib/actions/admin-mutation-context";

const revalidatePath: typeof nextRevalidatePath = (path, type) =>
  nextRevalidatePath(resolveAdminMutationPath(path), type);
const redirect: typeof nextRedirect = (path, type) =>
  nextRedirect(resolveAdminMutationPath(path), type);

function revalidateCalendarRetention() {
  revalidatePath("/");
  revalidatePath("/calendar");
  revalidatePath("/rehearsals");
  revalidatePath("/rehearsals/archive");
  revalidatePath("/practice");
  revalidatePath("admin:");
  revalidatePath("admin:/rehearsals");
  revalidatePath("admin:/calendar");
  revalidatePath("admin:/calendar/retention");
  revalidatePath("admin:/calendar-events");
  revalidatePath("admin:/calendar-retention");
}

export async function saveCalendarRetentionPolicyAction(formData: FormData) {
  const { supabase } = await requireAdmin();
  const archiveBefore = parseRetentionDate(String(formData.get("archive_before") ?? ""));
  const memberHideBefore = parseRetentionDate(String(formData.get("member_hide_before") ?? ""));
  const adminDeleteBefore = parseRetentionDate(
    String(formData.get("admin_delete_before") ?? ""),
  );

  validateRetentionPolicyDates({ adminDeleteBefore, archiveBefore, memberHideBefore });

  const { error } = await supabase.rpc("save_calendar_retention_policy", {
    target_archive_before: archiveBefore!,
    target_member_hide_before: memberHideBefore!,
    target_admin_delete_before: adminDeleteBefore,
  });

  if (error) {
    throw new Error(error.message);
  }

  revalidateCalendarRetention();
  redirect("admin:/calendar/retention?saved=1");
}

export async function runCalendarRetentionCleanupAction(formData: FormData) {
  if (formData.get("confirm_cleanup") !== "on") {
    throw new Error("Confirm the cleanup before running it.");
  }

  const { supabase } = await requireAdmin();
  const { data, error } = await supabase
    .rpc("run_calendar_retention_cleanup", {
    })
    .single();

  if (error || !data) throw new Error(error?.message ?? "Retention cleanup failed.");

  revalidateCalendarRetention();

  const params = new URLSearchParams({
    cleaned: "1",
    archived_rehearsals: String(data.archived_rehearsals),
    archived_calendar_events: String(data.archived_calendar_events),
    hidden_rehearsals: String(data.hidden_rehearsals),
    hidden_calendar_events: String(data.hidden_calendar_events),
  });

  redirect(`admin:/calendar/retention?${params.toString()}`);
}

export async function deleteCalendarRetentionItemsAction(formData: FormData) {
  if (formData.get("confirm_delete") !== "on") {
    throw new Error("Confirm permanent deletion before running it.");
  }

  const { supabase } = await requireAdmin();
  const { data, error } = await supabase
    .rpc("delete_calendar_retention_items", {
    })
    .single();

  if (error || !data) throw new Error(error?.message ?? "Retention deletion failed.");

  revalidateCalendarRetention();

  const params = new URLSearchParams({
    deleted: "1",
    deleted_rehearsals: String(data.deleted_rehearsals),
    deleted_calendar_events: String(data.deleted_calendar_events),
  });

  redirect(`admin:/calendar/retention?${params.toString()}`);
}

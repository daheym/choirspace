import { parseAdminOnboardingInput } from "@/lib/member-onboarding";

export const MAX_BULK_MEMBERS = 100;
export const BULK_CHUNK_SIZE = 2;
export type BulkMemberRow = {
  id: string;
  email: string;
  displayName: string;
  ensembleId: string;
  voiceGroupId: string;
  selected: boolean;
};
export type BulkStatus = "ready" | "add_ensemble" | "already_member" | "already_invited"
  | "retry_invitation" | "invalid" | "blocked" | "queued" | "processing"
  | "invited" | "membership_added" | "resent" | "failed" | "uncertain" | "skipped" | "ensemble_required";
export type BulkResult = { id: string; status: BulkStatus; message?: string };
export type BulkSnapshot = { operationId: string; rows: BulkMemberRow[]; results: BulkResult[] };

export function memberRowForm(row: BulkMemberRow) {
  const form = new FormData();
  form.set("email", row.email);
  form.set("display_name", row.displayName);
  form.set("role", "member");
  form.set("ensemble_assignments", JSON.stringify(row.ensembleId
    ? [{ ensembleId: row.ensembleId, voiceGroupId: row.voiceGroupId || null }] : []));
  return form;
}
export function validMemberRow(row: BulkMemberRow) {
  return !(!row.ensembleId && row.voiceGroupId)
    && !!parseAdminOnboardingInput("invite", memberRowForm(row)).data;
}
export function parseMemberEmails(input: string) {
  const seen = new Set<string>();
  let duplicates = 0;
  const rows: BulkMemberRow[] = [];
  for (const email of input.split(/[\s,;]+/u).filter(Boolean)) {
    const normalized = email.toLowerCase();
    if (seen.has(normalized)) { duplicates++; continue; }
    seen.add(normalized);
    const row = { id: String(rows.length + 1), email, displayName: "", ensembleId: "", voiceGroupId: "", selected: false };
    row.selected = validMemberRow(row);
    rows.push(row);
  }
  return { rows, duplicates };
}
export function editSelectedRows(rows: BulkMemberRow[], change: Partial<Pick<BulkMemberRow, "ensembleId" | "voiceGroupId">>) {
  return rows.map(row => row.selected ? { ...row, ...("ensembleId" in change ? { voiceGroupId: "" } : {}), ...change } : row);
}
export function actionableBulkStatus(status: BulkStatus) {
  return status === "ready" || status === "add_ensemble" || status === "retry_invitation";
}

// Input is untrusted even when invoked as a typed Server Action.
export function validateBulkRows(value: unknown): BulkMemberRow[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_BULK_MEMBERS) throw new Error("invalid_batch");
  const ids = new Set<string>();
  const emails = new Set<string>();
  return value.map(item => {
    if (!item || typeof item !== "object") throw new Error("invalid_batch");
    for (const key of ["id", "email", "displayName", "ensembleId", "voiceGroupId"]) {
      if (typeof item[key] !== "string" || item[key].length > 254) throw new Error("invalid_batch");
    }
    if (!/^[1-9][0-9]{0,5}$/.test(item.id) || ids.has(item.id) || emails.has(item.email.trim().toLowerCase())) throw new Error("invalid_batch");
    ids.add(item.id); emails.add(item.email.trim().toLowerCase());
    return { id: item.id, email: item.email.trim(), displayName: item.displayName.trim(),
      ensembleId: item.ensembleId, voiceGroupId: item.voiceGroupId, selected: item.selected === true };
  });
}

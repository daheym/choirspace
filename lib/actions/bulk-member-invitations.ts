"use server";

import { revalidatePath } from "next/cache";
import { runCanonicalAdminMutation, type AdminMutationContext } from "@/lib/actions/admin-mutation-context";
import { MemberOnboardingRepository } from "@/lib/privileged/member-onboarding-repository";
import { executeBulkMemberInvite, executeBulkInvitationRetry } from "@/lib/actions/member-onboarding";
import { actionableBulkStatus, BULK_CHUNK_SIZE, memberRowForm, validMemberRow, validateBulkRows,
  type BulkMemberRow, type BulkResult, type BulkSnapshot, type BulkStatus } from "@/lib/bulk-member-invitations";
import type { Json } from "@/types/database";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
type Repository = MemberOnboardingRepository;

async function classify(context: AdminMutationContext, repository: Repository, row: BulkMemberRow, currentOperationId?: string) {
  const result = (status: BulkStatus, extra = {}) => ({ id: row.id, status, ...extra });
  if (!validMemberRow(row)) return result("invalid");
  if (row.ensembleId) {
    const ensemble = await context.supabase.from("ensembles").select("id").eq("id", row.ensembleId).eq("status", "active").maybeSingle();
    if (ensemble.error) throw ensemble.error;
    if (!ensemble.data) return result("blocked");
    if (row.voiceGroupId) {
      const voice = await context.supabase.from("voice_groups").select("id").eq("ensemble_id", row.ensembleId).eq("id", row.voiceGroupId).eq("is_active", true).maybeSingle();
      if (voice.error) throw voice.error;
      if (!voice.data) return result("blocked");
    }
  }
  const email = row.email.toLowerCase();
  const [membership, invitation] = await Promise.all([
    repository.database.from("organization_memberships").select("*").eq("email_normalized", email).maybeSingle(),
    repository.database.from("choir_invitations").select("*").eq("email_normalized", email)
      .is("accepted_at", null).is("cancelled_at", null).maybeSingle(),
  ]);
  if (membership.error || invitation.error) throw new Error("lookup_failed");
  if (invitation.data) {
    // Retry preserves the recorded metadata, never silently applies new edits.
    return result(invitation.data.delivery_status === "failed" ? "retry_invitation" : "already_invited");
  }
  if (!membership.data || membership.data.status === "rejected") {
    const priorAttempt = await repository.database.from("bulk_member_operation_rows").select("status").eq("email_normalized", email).in("status", ["processing", "uncertain"])
      .neq("operation_id", currentOperationId ?? "00000000-0000-0000-0000-000000000000").limit(1).maybeSingle();
    if (priorAttempt.error) throw priorAttempt.error;
    if (priorAttempt.data) return result(priorAttempt.data.status === "uncertain" ? "uncertain" : "blocked");
    if (!row.ensembleId) {
      const ensembles = await context.supabase.from("ensembles").select("id").eq("status", "active");
      if (ensembles.error) throw ensembles.error;
      if (ensembles.data.length !== 1) return result("ensemble_required");
    }
    return result("ready");
  }
  if (membership.data.status !== "active") return result("blocked");
  if (!row.ensembleId) return result("already_member");
  const ensembleMember = await context.supabase.from("ensemble_memberships").select("id").eq("organization_membership_id", membership.data.id).eq("ensemble_id", row.ensembleId).maybeSingle();
  if (ensembleMember.error) throw ensembleMember.error;
  return result(ensembleMember.data ? "already_member" : membership.data.role === "owner" ? "blocked" : "add_ensemble");
}

export async function preflightBulkMembers(organizationId: string, input: unknown): Promise<BulkResult[]> {
  return runCanonicalAdminMutation(organizationId, async context => {
    const rows = validateBulkRows(input);
    const repository = new MemberOnboardingRepository(context.choirContext);
    return classifyRows(context, repository, rows);
  }, "membership_administration");
}

async function classifyRows(context: AdminMutationContext, repository: Repository, rows: BulkMemberRow[]) {
  const results: BulkResult[] = [];
  // Bounded read-only preflight. Delivery remains sequential.
  for (let index = 0; index < rows.length; index += 4) {
    results.push(...await Promise.all(rows.slice(index, index + 4).map(row => classify(context, repository, row))));
  }
  return results;
}

async function loadOperation(context: AdminMutationContext, repository: Repository, operationId: string) {
  if (!uuid.test(operationId)) throw new Error("invalid_operation");
  const { data, error } = await repository.database.from("bulk_member_operations").select("*")
    .eq("id", operationId)
    .eq("actor_membership_id", context.choirContext.membershipId).single();
  if (error || !data) throw new Error("operation_unavailable");
  return data;
}

async function snapshot(context: AdminMutationContext, repository: Repository, operationId: string): Promise<BulkSnapshot> {
  const operation = await loadOperation(context, repository, operationId);
  const { data, error } = await repository.database.from("bulk_member_operation_rows").select("*")
    .eq("operation_id", operationId).order("row_id");
  if (error) throw error;
  return { operationId, rows: validateBulkRows(operation.rows),
    results: (data ?? []).map(row => ({ id: row.row_id, status: row.status as BulkStatus, ...(row.message ? { message: row.message } : {}) })) };
}

export async function startBulkMembers(organizationId: string, operationId: string, input: unknown): Promise<BulkSnapshot> {
  return runCanonicalAdminMutation(organizationId, async context => {
    if (!uuid.test(operationId)) throw new Error("invalid_operation");
    const rows = validateBulkRows(input);
    if (!rows.some(row => row.selected && validMemberRow(row))) throw new Error("empty_batch");
    const repository = new MemberOnboardingRepository(context.choirContext);
    const db = repository.database;
    // Journal PII is short-lived and never stored in browser storage. Purge only
    // this actor's expired operations; successful invitation telemetry is canonical.
    const purge = await db.from("bulk_member_operations").delete()
      .eq("actor_membership_id", context.choirContext.membershipId)
      .lt("created_at", new Date(Date.now() - 30 * 86400000).toISOString());
    if (purge.error) throw purge.error;
    const classified = await classifyRows(context, repository, rows);
    const initialResults = classified.map((result, index) => ({ id: result.id,
      status: actionableBulkStatus(result.status) ? rows[index].selected ? "queued" : "skipped" : result.status }));
    const created = await db.rpc("start_bulk_member_operation", { target_id: operationId,
      target_actor_membership_id: context.choirContext.membershipId, target_rows: rows as unknown as Json,
      target_results: initialResults as Json });
    if (created.error) throw created.error;
    return snapshot(context, repository, operationId);
  }, "membership_administration");
}

export async function readBulkMembers(organizationId: string, operationId?: string): Promise<BulkSnapshot | null> {
  return runCanonicalAdminMutation(organizationId, async context => {
    const repository = new MemberOnboardingRepository(context.choirContext);
    if (operationId) return snapshot(context, repository, operationId);
    const recent = await repository.database.from("bulk_member_operations").select("id").eq("actor_membership_id", context.choirContext.membershipId)
      .gte("created_at", new Date(Date.now() - 30 * 86400000).toISOString())
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (recent.error) throw recent.error;
    return recent.data ? snapshot(context, repository, recent.data.id) : null;
  }, "membership_administration");
}

export async function processBulkMembers(organizationId: string, operationId: string): Promise<BulkSnapshot> {
  return runCanonicalAdminMutation(organizationId, async context => {
    const repository = new MemberOnboardingRepository(context.choirContext);
    const operation = await loadOperation(context, repository, operationId);
    const rows = validateBulkRows(operation.rows);
    const db = repository.database;
    const leaseId = crypto.randomUUID();
    const lease = await db.from("bulk_member_operations")
      .update({ lease_id: leaseId, lease_until: new Date(Date.now() + 5 * 60000).toISOString() })
      .eq("id", operationId).lt("lease_until", new Date().toISOString()).select("id");
    if (lease.error) throw lease.error;
    if (!lease.data?.length) return snapshot(context, repository, operationId);
    try {
      // A killed request may have sent email. Never automatically reclaim it.
      const expired = await db.from("bulk_member_operation_rows").update({ status: "uncertain", updated_at: new Date().toISOString() })
        .eq("operation_id", operationId).eq("status", "processing").lt("updated_at", new Date(Date.now() - 5 * 60000).toISOString());
      if (expired.error) throw expired.error;
      const pending = await db.from("bulk_member_operation_rows").select("row_id").eq("operation_id", operationId)
        .eq("status", "queued").order("row_id").limit(BULK_CHUNK_SIZE);
      if (pending.error) throw pending.error;
      for (const pendingRow of pending.data ?? []) {
        const row = rows.find(item => item.id === pendingRow.row_id)!;
        const claimed = await db.from("bulk_member_operation_rows").update({ status: "processing", updated_at: new Date().toISOString() })
          .eq("operation_id", operationId).eq("row_id", row.id).eq("status", "queued").select("row_id");
        if (claimed.error?.code === "23505") continue; // Another operation owns this recipient.
        if (claimed.error) throw claimed.error;
        if (!claimed.data?.length) continue;
        let status: BulkStatus = "failed";
        let message: string | null = null;
        try {
          const preflight = await classify(context, repository, row, operationId);
          if (!actionableBulkStatus(preflight.status)) status = preflight.status;
          else if (preflight.status === "add_ensemble") {
            const membership = await db.from("organization_memberships").select("id")
              .eq("email_normalized", row.email.toLowerCase()).single();
            if (membership.error) throw membership.error;
            const added = await context.supabase.rpc("add_member_initial_ensemble", {
              target_membership_id: membership.data.id, target_ensemble_id: row.ensembleId, target_voice_group_id: row.voiceGroupId || null });
            if (added.error) throw added.error;
            status = "membership_added";
          } else if (preflight.status === "retry_invitation") {
            const invitation = await db.from("choir_invitations").select("id")
              .eq("email_normalized", row.email.toLowerCase()).is("accepted_at", null).is("cancelled_at", null).single();
            if (invitation.error) throw invitation.error;
            const form = new FormData(); form.set("invitation_id", invitation.data.id);
            status = (await executeBulkInvitationRetry(form)).ok ? "resent" : "failed";
          } else {
            const outcome = await executeBulkMemberInvite(memberRowForm(row));
            status = outcome.status === "error" ? "failed" : "invited";
            message = outcome.message ?? null;
          }
        } catch {
          // Exception may occur after provider acceptance; do not offer blind retry.
          status = "uncertain";
        }
        const saved = await db.from("bulk_member_operation_rows").update({ status, message, updated_at: new Date().toISOString() })
          .eq("operation_id", operationId).eq("row_id", row.id).eq("status", "processing").select("row_id").single();
        if (saved.error) throw saved.error;
      }
      revalidatePath(`/o/${organizationId}/admin/members`);
      return snapshot(context, repository, operationId);
    } finally {
      const released = await db.from("bulk_member_operations").update({ lease_id: null, lease_until: new Date(0).toISOString() })
        .eq("id", operationId).eq("lease_id", leaseId);
      if (released.error) throw released.error;
    }
  }, "membership_administration");
}

export async function retryBulkMembers(organizationId: string, operationId: string): Promise<BulkSnapshot> {
  return runCanonicalAdminMutation(organizationId, async context => {
    const repository = new MemberOnboardingRepository(context.choirContext);
    await loadOperation(context, repository, operationId);
    const result = await repository.database.from("bulk_member_operation_rows").update({ status: "queued", message: null })
      .eq("operation_id", operationId).eq("status", "failed");
    if (result.error) throw result.error;
    return snapshot(context, repository, operationId);
  }, "membership_administration");
}

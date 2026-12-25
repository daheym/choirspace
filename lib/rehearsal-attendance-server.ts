import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  Database,
  OrganizationMembership,
  RehearsalAttendance,
} from "@/types/database";

const attendanceRoles = new Set(["owner", "admin", "member"]);
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

type AttendanceMembership = Pick<
  OrganizationMembership,
  | "user_id"
  | "display_name"
  | "id"
  | "role"
  | "status"
>;

type AttendanceEnsembleMembership = Readonly<{
  ensemble_id: string;

  organization_membership_id: string;
  voice_group_id: string | null;
}>;

export type RehearsalAttendanceCandidate = {
  userId: string;
  displayName: string | null;
  voiceGroupId: string | null;
  attendance: RehearsalAttendance | null;
};

/**
 * A rehearsal participant who is no longer a member of this organization.
 *
 * Attendance is historical rehearsal data: the row survives the membership and
 * keeps counting, but it stops naming anybody. What is left is deliberately the
 * smallest thing that still tells the truth about the rehearsal — whether they
 * were there, and which voice they sang, as a label snapshot taken when the
 * membership was removed.
 *
 * There is no `userId` and no `membershipId` here on purpose: the anonymized row
 * no longer carries either, so neither can be rendered, linked, or submitted
 * back. `attendanceId` is the attendance row's own key, used only so the list
 * has a stable identity to render with.
 */
export type RehearsalFormerParticipant = {
  attendanceId: string;
  attended: boolean;
  voiceGroupLabel: string | null;
};

export type RehearsalAttendanceModel = {
  candidates: RehearsalAttendanceCandidate[];
  formerParticipants: RehearsalFormerParticipant[];
  unlinkedAttendance: RehearsalAttendance[];
};

export type RehearsalAttendanceUpsert = {
  rehearsal_id: string;
  user_id: string;
  attended: boolean;
  note: string | null;
};

function exactAttendance(
  row: RehearsalAttendance,
  rehearsalId: string,
) {
  return (
    row.rehearsal_id === rehearsalId
  );
}

export function buildRehearsalAttendanceModel(
  ensembleId: string,
  rehearsalId: string,
  memberships: AttendanceMembership[],
  ensembleMemberships: AttendanceEnsembleMembership[],
  attendanceRows: RehearsalAttendance[],
): RehearsalAttendanceModel {
  const membershipsById = new Map<string, AttendanceMembership>();

  for (const membership of memberships) {
    if (
      !membershipsById.has(membership.id)
    ) {
      membershipsById.set(membership.id, membership);
    }
  }

  const exactMemberships = new Map<
    string,
    AttendanceMembership & { ensembleVoiceGroupId: string | null }
  >();
  for (const ensembleMembership of ensembleMemberships) {
    if (
      ensembleMembership.ensemble_id !== ensembleId
    ) continue;

    const membership = membershipsById.get(
      ensembleMembership.organization_membership_id,
    );
    if (
      membership?.user_id &&
      membership.status === "active" &&
      attendanceRoles.has(membership.role)
    ) {
      exactMemberships.set(membership.user_id, {
        ...membership,
        ensembleVoiceGroupId: ensembleMembership.voice_group_id,
      });
    }
  }

  const attendanceByUserId = new Map<string, RehearsalAttendance>();
  const unlinkedAttendance: RehearsalAttendance[] = [];

  for (const row of attendanceRows) {
    if (!exactAttendance(row, rehearsalId)) continue;
    if (!row.user_id || !exactMemberships.has(row.user_id)) {
      unlinkedAttendance.push(row);
      continue;
    }
    if (!attendanceByUserId.has(row.user_id)) {
      attendanceByUserId.set(row.user_id, row);
    }
  }

  const candidateIds = new Set<string>(exactMemberships.keys());

  const candidates = [...candidateIds].map((userId) => {
    const membership = exactMemberships.get(userId);
    return {
      userId,
      displayName: membership?.display_name ?? null,
      voiceGroupId: membership?.ensembleVoiceGroupId ?? null,
      attendance: attendanceByUserId.get(userId) ?? null,
    };
  });

  candidates.sort((left, right) => {
    const nameComparison = (left.displayName ?? "").localeCompare(
      right.displayName ?? "",
      undefined,
      { sensitivity: "base" },
    );
    return nameComparison || left.userId.localeCompare(right.userId);
  });
  unlinkedAttendance.sort((left, right) => left.id.localeCompare(right.id));

  // A row with no identity link is a former member of this organization,
  // whether it was anonymized deliberately by a removal or detached earlier by
  // an Auth deletion that predates the snapshot. Both read the same way to an
  // administrator, and both keep counting: they are separated here from the
  // editable candidates rather than dropped, which is what makes the rehearsal
  // total identical before and after a removal.
  const formerParticipants = unlinkedAttendance.map((row) => ({
    attendanceId: row.id,
    attended: row.attended === true,
    voiceGroupLabel: row.voice_group_label_snapshot ?? null,
  }));

  formerParticipants.sort((left, right) => {
    const voiceComparison = (left.voiceGroupLabel ?? "").localeCompare(
      right.voiceGroupLabel ?? "",
      undefined,
      { sensitivity: "base" },
    );
    return voiceComparison || left.attendanceId.localeCompare(right.attendanceId);
  });

  return { candidates, formerParticipants, unlinkedAttendance };
}

export async function loadRehearsalAttendanceModel(
  supabase: SupabaseClient<Database>,
  ensembleId: string,
  rehearsalId: string,
) {
  const [membershipsResult, ensembleMembershipsResult, attendanceResult] = await Promise.all([
    supabase
      .from("organization_memberships")
      .select(
        "id, user_id, display_name, role, status",
      ),
    supabase
      .from("ensemble_memberships")
      .select(
        "ensemble_id, organization_membership_id, voice_group_id",
      )
      .eq("ensemble_id", ensembleId),
    supabase
      .from("rehearsal_attendance")
      .select("*")
      .eq("rehearsal_id", rehearsalId),
  ]);

  if (membershipsResult.error) {
    throw new Error(membershipsResult.error.message);
  }
  if (ensembleMembershipsResult.error) {
    throw new Error(ensembleMembershipsResult.error.message);
  }
  if (attendanceResult.error) {
    throw new Error(attendanceResult.error.message);
  }

  return buildRehearsalAttendanceModel(
    ensembleId,
    rehearsalId,
    membershipsResult.data ?? [],
    ensembleMembershipsResult.data ?? [],
    attendanceResult.data ?? [],
  );
}

function normalizedIds(formData: FormData, name: string, invalidMessage: string) {
  const ids: string[] = [];
  const seen = new Set<string>();

  for (const value of formData.getAll(name)) {
    if (typeof value !== "string" || !uuidPattern.test(value)) {
      throw new Error(invalidMessage);
    }
    const normalized = value.toLowerCase();
    if (seen.has(normalized)) {
      throw new Error(invalidMessage);
    }
    seen.add(normalized);
    ids.push(normalized);
  }

  return ids;
}

export function prepareRehearsalAttendanceRows(
  formData: FormData,
  model: RehearsalAttendanceModel,
  rehearsalId: string,
  invalidMessage: string,
): RehearsalAttendanceUpsert[] {
  const representedIds = normalizedIds(
    formData,
    "attendance_candidate_ids",
    invalidMessage,
  );
  const attendedIds = normalizedIds(
    formData,
    "attended_user_ids",
    invalidMessage,
  );
  const eligibleIds = new Set(
    model.candidates.map((candidate) => candidate.userId.toLowerCase()),
  );
  const representedIdSet = new Set(representedIds);

  if (representedIds.some((userId) => !eligibleIds.has(userId))) {
    throw new Error(invalidMessage);
  }
  if (attendedIds.some((userId) => !representedIdSet.has(userId))) {
    throw new Error(invalidMessage);
  }

  const noteValues = new Map<string, string | null>();
  for (const [key] of formData.entries()) {
    if (!key.startsWith("note_")) continue;
    const userId = key.slice("note_".length).toLowerCase();
    if (!uuidPattern.test(userId) || !representedIdSet.has(userId)) {
      throw new Error(invalidMessage);
    }
    const values = formData.getAll(key);
    if (
      noteValues.has(userId) ||
      values.length !== 1 ||
      typeof values[0] !== "string"
    ) {
      throw new Error(invalidMessage);
    }
    const note = values[0].trim();
    noteValues.set(userId, note || null);
  }

  if (
    noteValues.size !== representedIds.length ||
    representedIds.some((userId) => !noteValues.has(userId))
  ) {
    throw new Error(invalidMessage);
  }

  const attendedIdSet = new Set(attendedIds);
  return representedIds.sort().map((userId) => ({
    rehearsal_id: rehearsalId,
    user_id: userId,
    attended: attendedIdSet.has(userId),
    note: noteValues.get(userId) ?? null,
  }));
}

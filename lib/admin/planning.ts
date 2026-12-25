import "server-only";

import {
  RECORDING_RELATIONS_SELECT,
  type RecordingWithRelations,
  type RecordingWithUrl,
  withRecordingSignedUrls,
} from "@/lib/recordings";
import type { AdminRouteContext } from "@/lib/access/admin-route-context";
import type { EnsembleRouteContext } from "@/lib/access/ensemble-route-context";
import type {
  CalendarEvent,
  Project,
  Rehearsal,
  RehearsalAttendance,
  UserResourceActivity,
} from "@/types/database";
import {
  requireValidatedAdminReadContext,
  throwIfReadFailed,
} from "@/lib/admin/read-context";
import { hasCalendarPeriodEnded } from "@/lib/calendar-period";
import {
  REHEARSAL_VOICE_GROUP_RELATION,
  REHEARSAL_VOICE_GROUPS_RELATION,
} from "@/lib/rehearsal-relations";
import type { ConcertProgramItemWithPiece } from "@/lib/concerts/program";

type AdminRehearsal = Rehearsal & {
  rehearsal_pieces?: Array<{
    actually_rehearsed: boolean | null;
    note: string | null;

    piece_id: string | null;
    planned: boolean | null;
    sort_order: number | null;
    worked_on_note: string | null;
    pieces: {
      id: string;

      slug: string;
      title: string;
    } | null;
  }>;
  rehearsal_voice_groups?: Array<{
    ensemble_id: string | null;

    voice_group_id: string;
    voice_groups: {
      ensemble_id: string | null;
      id: string;
      is_active: boolean;
      name: string;

      short_name: string | null;
      /** Needed by `voiceAudienceLabel`, which lists the audience in choir order. */
      sort_order: number;
    } | null;
  }>;
};

type AdminProjectPiece = Readonly<{
  piece_id: string;
  project_id: string;
  sort_order: number | null;
  pieces: Readonly<{
    id: string;

    slug: string;
    title: string;
  }> | null;
}>;

type AdminProject = Project & import("@/lib/concerts/audience").ConcertAudience & {
  project_pieces?: AdminProjectPiece[];
};

export type AdminCalendarModel = Readonly<{
  events: readonly CalendarEvent[];
  organizationId: string;
}>;

export type AdminCalendarDetailModel = Readonly<{
  event: CalendarEvent;
  organizationId: string;
}>;

export type AdminRehearsalSummary = Readonly<{
  attendedCount: number;
  rehearsal: AdminRehearsal;
}>;

export type AdminRehearsalsModel = Readonly<{
  archived: readonly AdminRehearsalSummary[];
  ensembleId: string;
  memberCount: number;
  organizationId: string;
  upcoming: readonly AdminRehearsalSummary[];
}>;

export type AdminRehearsalDetailModel = Readonly<{
  privateNotes: string;
  ensembleId: string;
  attendance: Readonly<{
    attended: number;
    recorded: number;
  }>;
  engagement: Readonly<{
    detailViewed: number;
    notesViewed: number;
  }>;
  organizationId: string;
  rehearsal: AdminRehearsal;
}>;

export type AdminConcertsModel = Readonly<{
  archived: readonly AdminProject[];
  organizationId: string;
  upcoming: readonly AdminProject[];
}>;

export type AdminConcertDetailModel = Readonly<{
  concert: Project;
  organizationId: string;
  pieces: readonly AdminProjectPiece[];
  program: readonly ConcertProgramItemWithPiece[];
  recordings: readonly RecordingWithUrl[];
}>;

export async function loadAdminCalendar(
  context: AdminRouteContext,
): Promise<AdminCalendarModel> {
  const organizationId = requireValidatedAdminReadContext(context);
  const result = await context.supabase
    .from("calendar_events")
    .select("*")
    .order("starts_at", { ascending: false });
  throwIfReadFailed(result);

  return Object.freeze({
    events: Object.freeze(
      ((result.data ?? []) as CalendarEvent[]),
    ),
    organizationId,
  });
}

export async function loadAdminCalendarDetail(
  context: AdminRouteContext,
  eventId: string,
): Promise<AdminCalendarDetailModel | null> {
  const organizationId = requireValidatedAdminReadContext(context);
  const result = await context.supabase
    .from("calendar_events")
    .select("*")
    .eq("id", eventId)
    .maybeSingle();
  throwIfReadFailed(result);
  const event = result.data as CalendarEvent | null;

  return event
    ? Object.freeze({ event, organizationId })
    : null;
}

export async function loadAdminRehearsals(
  context: EnsembleRouteContext,
  now = new Date(),
): Promise<AdminRehearsalsModel> {
  const organizationId = requireValidatedEnsembleAdminReadContext(context);
  const { ensembleId } = context;
  const { supabase } = context.organizationContext;
  const results = await Promise.all([
    adminRehearsalsQuery(context)
      .order("starts_at", { ascending: false }),
    supabase
      .from("rehearsal_attendance")
      .select("rehearsal_id, attended"),
    supabase
      .from("ensemble_memberships")
      .select("id", { count: "exact", head: true })
      .eq("ensemble_id", ensembleId),
  ]);
  results.forEach(throwIfReadFailed);
  const [rehearsalsResult, attendanceResult, membersResult] = results;
  const rehearsals = ((rehearsalsResult.data ?? []) as AdminRehearsal[]).filter(
    (rehearsal) => validAdminRehearsal(rehearsal, ensembleId),
  );
  const attendance = ((attendanceResult.data ?? []) as RehearsalAttendance[]);
  const summaries = rehearsals.map((rehearsal) =>
    Object.freeze({
      attendedCount: attendance.filter(
        (row) => row.rehearsal_id === rehearsal.id && row.attended,
      ).length,
      rehearsal,
    }),
  );
  const nowIso = now.toISOString();

  return Object.freeze({
    archived: Object.freeze(
      summaries.filter(({ rehearsal }) =>
        Boolean(
          rehearsal.archived_at ||
            hasCalendarPeriodEnded(rehearsal.starts_at, rehearsal.ends_at, nowIso),
        ),
      ),
    ),
    ensembleId,
    memberCount: membersResult.count ?? 0,
    organizationId,
    upcoming: Object.freeze(
      summaries
        .filter(({ rehearsal }) =>
          !rehearsal.archived_at &&
          !hasCalendarPeriodEnded(rehearsal.starts_at, rehearsal.ends_at, nowIso),
        )
        .toSorted((a, b) => a.rehearsal.starts_at.localeCompare(b.rehearsal.starts_at)),
    ),
  });
}

export async function loadAdminRehearsalDetail(
  context: EnsembleRouteContext,
  rehearsalId: string,
): Promise<AdminRehearsalDetailModel | null> {
  const organizationId = requireValidatedEnsembleAdminReadContext(context);
  const { ensembleId } = context;
  const { supabase } = context.organizationContext;
  const rehearsalResult = await adminRehearsalsQuery(context)
    .eq("id", rehearsalId)
    .maybeSingle();
  throwIfReadFailed(rehearsalResult);
  const rehearsal = rehearsalResult.data as AdminRehearsal | null;

  if (!rehearsal || !validAdminRehearsal(rehearsal, ensembleId)) {
    return null;
  }

  const results = await Promise.all([
    supabase
      .from("rehearsal_attendance")
      .select("rehearsal_id, user_id, attended")
      .eq("rehearsal_id", rehearsal.id),
    supabase
      .from("organization_memberships")
      .select("id, user_id")
      .eq("status", "active")
      .in("role", ["member", "admin", "owner"]),
    supabase
      .from("ensemble_memberships")
      .select("organization_membership_id, ensemble_id")
      .eq("ensemble_id", ensembleId),
    supabase
      .from("user_resource_activity")
      .select("user_id, resource_id, resource_type")
      .eq("resource_id", rehearsal.id)
      .in("resource_type", ["rehearsal", "rehearsal_notes"]),
    supabase.from("rehearsal_private_notes").select("notes").eq("ensemble_id", ensembleId)
      .eq("rehearsal_id", rehearsal.id).maybeSingle(),
  ]);
  results.forEach(throwIfReadFailed);
  const [attendanceResult, membersResult, ensembleMembersResult, activityResult, privateNotesResult] = results;
  const ensembleOrganizationMembershipIds = new Set(
    (ensembleMembersResult.data ?? []).map(
      (membership) => membership.organization_membership_id,
    ),
  );
  const activeMemberIds = new Set(
    (membersResult.data ?? [])
      .filter((row) => ensembleOrganizationMembershipIds.has(row.id))
      .map((row) => row.user_id),
  );
  // Attendance is historical rehearsal data, so it is scoped by choir and
  // rehearsal only. It is deliberately *not* narrowed to people who are still
  // active members: a rehearsal's recorded and present counts describe the
  // rehearsal, and they must read the same before and after somebody leaves the
  // choir. Rows anonymized by a member removal have no user_id at all and would
  // otherwise silently drop out of the statistics they are part of.
  //
  // Engagement below is the opposite case and keeps its live-member filter:
  // it describes who is currently engaging, and a removed member's activity is
  // deleted outright rather than retained.
  const attendance = ((attendanceResult.data ?? []) as RehearsalAttendance[]).filter(
    (row) =>
      row.rehearsal_id === rehearsal.id,
  );
  const activity = ((activityResult.data ?? []) as UserResourceActivity[]).filter(
    (row) =>
      row.resource_id === rehearsal.id &&
      activeMemberIds.has(row.user_id),
  );

  return Object.freeze({
    attendance: Object.freeze({
      attended: attendance.filter((row) => row.attended).length,
      recorded: attendance.length,
    }),
    engagement: Object.freeze({
      detailViewed: distinctUsers(activity, "rehearsal"),
      notesViewed: distinctUsers(activity, "rehearsal_notes"),
    }),
    privateNotes: privateNotesResult.data?.notes ?? "",
    ensembleId,
    organizationId,
    rehearsal,
  });
}

export async function loadAdminConcerts(
  context: AdminRouteContext,
  now = new Date(),
): Promise<AdminConcertsModel> {
  const organizationId = requireValidatedAdminReadContext(context);
  const result = await context.supabase
    .from("projects")
    .select(
      "*, project_ensembles(ensembles(name, status)), project_pieces(project_id, piece_id, sort_order, pieces(id, slug, title))",
    )
    .order("starts_at", { ascending: true, nullsFirst: false })
    .order("title", { ascending: true });
  throwIfReadFailed(result);
  const projects = ((result.data ?? []) as AdminProject[]).filter(
    (project) => validAdminProject(project),
  );
  const nowIso = now.toISOString();

  return Object.freeze({
    archived: Object.freeze(
      projects.filter((project) => Boolean(project.starts_at && project.starts_at < nowIso)),
    ),
    organizationId,
    upcoming: Object.freeze(
      projects.filter((project) => !project.starts_at || project.starts_at >= nowIso),
    ),
  });
}

export async function loadAdminConcertDetail(
  context: AdminRouteContext,
  concertId: string,
): Promise<AdminConcertDetailModel | null> {
  const organizationId = requireValidatedAdminReadContext(context);
  const { supabase } = context;
  const concertResult = await supabase
    .from("projects")
    .select("*")
    .eq("id", concertId)
    .maybeSingle();
  throwIfReadFailed(concertResult);
  const concert = concertResult.data as Project | null;

  if (!concert) {
    return null;
  }

  const [piecesResult, programResult, recordingsResult] = await Promise.all([
    supabase
      .from("project_pieces")
      .select("project_id, piece_id, sort_order, pieces(id, slug, title)")
      .eq("project_id", concert.id)
      .order("sort_order", { ascending: true })
      .order("piece_id", { ascending: true }),
    supabase
      .from("concert_program_items")
      .select(
        "*, pieces(id, composer, slug, title)",
      )
      .eq("concert_id", concert.id)
      .order("sort_order", { ascending: true })
      .order("id", { ascending: true }),
    supabase
      .from("recordings")
      .select(RECORDING_RELATIONS_SELECT)
      .eq("project_id", concert.id)
      .order("recording_date", { ascending: false, nullsFirst: false })
      .order("title", { ascending: true }),
  ]);
  [piecesResult, programResult, recordingsResult].forEach(throwIfReadFailed);
  const pieces = ((piecesResult.data ?? []) as AdminProjectPiece[]).filter(
    (link) =>
      link.project_id === concert.id,
  );
  const recordings = ((recordingsResult.data ?? []) as RecordingWithRelations[]).filter(
    (recording) =>
      recording.project_id === concert.id,
  );
  const program = ((programResult.data ?? []) as ConcertProgramItemWithPiece[])
    .filter(
      (item) =>
        item.concert_id === concert.id &&
        (!item.pieces || item.pieces.id === item.piece_id),
    );
  const signedRecordings = await withRecordingSignedUrls(
    supabase,
    recordings,
    context.choirContext,
  );

  return Object.freeze({
    concert,
    organizationId,
    pieces: Object.freeze(pieces),
    program: Object.freeze(program),
    recordings: Object.freeze(signedRecordings),
  });
}

function adminRehearsalsQuery(context: EnsembleRouteContext) {
  const { ensembleId } = context;

  return context.organizationContext.supabase
    .from("rehearsals")
    .select(
      `*, ${REHEARSAL_VOICE_GROUPS_RELATION}(ensemble_id, voice_group_id, ${REHEARSAL_VOICE_GROUP_RELATION}(id, ensemble_id, name, short_name, sort_order, is_active)), rehearsal_pieces(piece_id, note, worked_on_note, planned, actually_rehearsed, sort_order, pieces(id, slug, title))`,
    )
    .eq("ensemble_id", ensembleId)
    .eq("rehearsal_voice_groups.ensemble_id", ensembleId)
    .eq("rehearsal_voice_groups.voice_groups.ensemble_id", ensembleId);
}

function validAdminRehearsal(
  rehearsal: AdminRehearsal,
  ensembleId?: string,
) {
  return (
    (!ensembleId || rehearsal.ensemble_id === ensembleId) &&
    (rehearsal.rehearsal_voice_groups ?? []).every(
      (link) =>
        link.ensemble_id === rehearsal.ensemble_id &&
        (!link.voice_groups || (
          link.voice_groups.ensemble_id === rehearsal.ensemble_id
        )),
    )
  );
}

function validAdminProject(project: AdminProject) {
  return (
    (project.project_pieces ?? []).every(
      (link) =>
        link.project_id === project.id,
    )
  );
}

function distinctUsers(activity: UserResourceActivity[], resourceType: string) {
  return new Set(
    activity
      .filter((row) => row.resource_type === resourceType)
      .map((row) => row.user_id),
  ).size;
}

function requireValidatedEnsembleAdminReadContext(
  context: EnsembleRouteContext,
) {
  if (
    (context.role !== "owner" && context.role !== "admin") ||
    !context.capabilities.includes("ensemble_rehearsals_management")
  ) {
    throw new Error("An active exact-Ensemble owner or admin is required.");
  }

  return context.organizationId;
}

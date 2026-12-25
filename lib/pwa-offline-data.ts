import { collectLearningPieces, type LearningLink } from "@/lib/offline/automatic-selection";
import "server-only";

import {
  activeCalendarPeriodOrFilter,
  pastCalendarPeriodOrFilter,
} from "@/lib/calendar-period";
import {
  audienceVoiceGroups,
  type VoiceGroupAudienceLink,
} from "@/lib/voice-groups";
import { REHEARSAL_ARCHIVE_OR_FILTER } from "@/lib/rehearsals";
import {
  REHEARSAL_VOICE_GROUP_RELATION,
  REHEARSAL_VOICE_GROUPS_RELATION,
} from "@/lib/rehearsal-relations";
import {
  offlineAuthorityExpiresAt,
  offlineSnapshotSchemaVersion,
  type OfflineChoirData,
  type OfflineCalendarItem,
  type OfflinePracticeAssignment,
  type OfflineRehearsal,
  type OfflineSnapshotEnvelope,
} from "@/lib/pwa";
import type { createClient } from "@/lib/supabase/server";
import type { ChoirContext } from "@/lib/access/organization-access";
import type {
  Piece,
  PracticeAssignment,
  Rehearsal,
  VoiceGroup,
  CalendarEvent,
  Project,
} from "@/types/database";

type EnsembleVoiceGroupLink = VoiceGroupAudienceLink & {
  ensemble_id?: string | null;

  voice_groups: (Pick<
    VoiceGroup,
    "id" | "name" | "short_name" | "sort_order" | "is_active"
  > & { ensemble_id?: string | null; }) | null;
};

type RehearsalForOffline = Pick<
  Rehearsal,
  | "archive_summary"
  | "audience_scope"
  | "correction_notes"
  | "description"
  | "ends_at"
  | "ensemble_id"
  | "homework_notes"
  | "id"
  | "is_cancelled"
  | "location"
  | "planned_notes"
  | "starts_at"
  | "type"
  | "worked_on_notes"
> & {
  rehearsal_voice_groups?: EnsembleVoiceGroupLink[];
  rehearsal_pieces?: {
    note: string | null;
    worked_on_note: string | null;
    planned: boolean | null;
    actually_rehearsed: boolean | null;
    sort_order: number | null;
    pieces: (Pick<Piece, "id" | "title"> & { }) | null;
  }[];
  rehearsal_practice_sections?: {
    sort_order: number | null;
    practice_sections: {
      end_measure: number | null;
      id: string;
      pieces: (Pick<Piece, "id" | "title"> & { }) | null;
      start_measure: number | null;
      title: string;
    } | null;
  }[];
};

type PracticeAssignmentForOffline = Pick<
  PracticeAssignment,
  | "audience_scope"
  | "description"
  | "due_at"
  | "ensemble_id"
  | "id"
  | "title"
> & {
  pieces: (Pick<Piece, "id" | "title" | "status"> & {
  }) | null;
  practice_assignment_voice_groups?: EnsembleVoiceGroupLink[];
};

type PieceForOffline = Pick<
  Piece,
  "category" | "composer" | "id" | "status" | "title"
> & {
  ensemble_pieces?: { ensemble_id: string; status: "active" | "archived" }[];
};

type OfflineDataContext = Readonly<{
  supabase: Awaited<ReturnType<typeof createClient>>;
  choirContext: ChoirContext;
}>;

// Keep the deployed composite relationship explicit at runtime. Typing this as a
// string lets older generated database types coexist with the compatible schema.
const rehearsalSelect: string =
  `id, ensemble_id, audience_scope, archive_summary, correction_notes, description, ends_at, homework_notes, is_cancelled, location, planned_notes, starts_at, type, worked_on_notes, ${REHEARSAL_VOICE_GROUPS_RELATION}(ensemble_id, voice_group_id, ${REHEARSAL_VOICE_GROUP_RELATION}(id, ensemble_id, name, short_name, sort_order, is_active)), rehearsal_pieces(note, worked_on_note, planned, actually_rehearsed, sort_order, pieces(id, title)), rehearsal_practice_sections:rehearsal_practice_sections!rehearsal_practice_sections_organization_rehearsal_fkey(sort_order, practice_sections:practice_sections!rehearsal_practice_sections_organization_section_fkey(id, title, start_measure, end_measure, pieces(id, title)))`;

export async function loadOfflineSnapshot(
  { supabase, choirContext }: OfflineDataContext,
  generatedAt = new Date().toISOString(),
): Promise<OfflineSnapshotEnvelope> {
  if (choirContext.role === "guest") {
    return envelope(choirContext, generatedAt, emptyOfflineData(generatedAt));
  }

  const [
    upcomingResult,
    recentResult,
    assignmentsResult,
    pieces,
    upcomingEventsResult,
    recentEventsResult,
    upcomingConcertsResult,
    recentConcertsResult,
  ] = await Promise.all([
    rehearsalQuery(supabase)
      .or(activeCalendarPeriodOrFilter(generatedAt))
      .order("starts_at", { ascending: true })
      .limit(1),
    rehearsalQuery(supabase)
      .or(pastCalendarPeriodOrFilter(generatedAt))
      .or(REHEARSAL_ARCHIVE_OR_FILTER)
      .order("starts_at", { ascending: false })
      .limit(1),
    choirContext.role === "member"
      ? supabase
      .from("practice_assignments")
      .select(
        "id, ensemble_id, title, description, audience_scope, due_at, practice_assignment_voice_groups:practice_assignment_voice_groups!practice_assignment_voice_groups_ensemble_assignment_fkey(ensemble_id, voice_group_id, voice_groups:voice_groups!practice_assignment_voice_groups_ensemble_voice_group_fkey(id, ensemble_id, name, short_name, sort_order, is_active)), pieces:pieces!practice_assignments_organization_piece_fkey(id, title, status)",
      )
      .eq("is_active", true)
      .order("due_at", { ascending: true, nullsFirst: false })
      .order("created_at", { ascending: true })
      .order("title", { ascending: true })
      .order("id", { ascending: true })
      .limit(20)
      : Promise.resolve({ data: [], error: null }),
    collectLearningPieces(async (after, limit) => {
      // Page the links themselves so an embedded relation cannot silently
      // truncate a multi-ensemble piece. RLS applies to all three tables.
      const query = supabase.from("ensemble_pieces")
        .select("id, ensemble_id, pieces!inner(id, title, composer, category, status), ensembles!inner(status)", { count: "exact" })
        .eq("status", "active")
        .eq("ensembles.status", "active")
        .eq("pieces.is_visible", true)
        .eq("pieces.status", "in_progress")
        .order("id").limit(limit);
      const { data, count, error } = await (after ? query.gt("id", after) : query);
      return { data: data as unknown as LearningLink[] | null, count, error };
    }),
    supabase
      .from("calendar_events")
      .select("*")
      .eq("visibility", "members")
      .is("member_hidden_at", null)
      .or(activeCalendarPeriodOrFilter(generatedAt))
      .order("starts_at", { ascending: true })
      .limit(20),
    supabase
      .from("calendar_events")
      .select("*")
      .eq("visibility", "members")
      .is("member_hidden_at", null)
      .or(pastCalendarPeriodOrFilter(generatedAt))
      .order("starts_at", { ascending: false })
      .limit(10),
    supabase
      .from("projects")
      .select("*")
      .eq("is_published", true)
      .gte("starts_at", generatedAt)
      .order("starts_at", { ascending: true, nullsFirst: false })
      .limit(20),
    supabase
      .from("projects")
      .select("*")
      .eq("is_published", true)
      .lt("starts_at", generatedAt)
      .order("starts_at", { ascending: false, nullsFirst: false })
      .limit(10),
  ]);

  if (
    upcomingResult.error ||
    recentResult.error ||
    assignmentsResult.error ||
    upcomingEventsResult.error ||
    recentEventsResult.error ||
    upcomingConcertsResult.error ||
    recentConcertsResult.error
  ) {
    throw new Error("The offline snapshot could not be loaded.");
  }

  const upcoming = (upcomingResult.data ?? []) as unknown as RehearsalForOffline[];
  const recent = (recentResult.data ?? []) as unknown as RehearsalForOffline[];
  const assignments = (assignmentsResult.data ?? []) as PracticeAssignmentForOffline[];
  const assignmentIds = assignments.map((assignment) => assignment.id);
  const { data: retentionPolicies, error: retentionError } = choirContext.role === "member" && assignmentIds.length > 0
    ? await supabase.from("practice_assignment_retention_policy")
        .select("ensemble_id, member_visible_days, completed_visible_days, guided_practice_days")
    : { data: [], error: null };
  if (retentionError) throw retentionError;
  const retentionByEnsemble = new Map((retentionPolicies ?? []).map(row => [row.ensemble_id, {
    member_visible_days: row.member_visible_days,
    completed_visible_days: row.completed_visible_days,
    guided_practice_days: row.guided_practice_days,
  }]));
  const assignmentActivityResult =
    choirContext.role === "member" && assignmentIds.length > 0
      ? await supabase
          .from("practice_assignment_completions")
          .select("resource_id, completed_at")
          .eq("user_id", choirContext.userId)
          .in("resource_id", assignmentIds)
      : { data: [], error: null };
  if (assignmentActivityResult.error) {
    throw new Error("The offline snapshot could not be loaded.");
  }
  const workedOnAssignmentIds = new Set(
    (assignmentActivityResult.data ?? [])
      .filter((activity) => activity.completed_at !== null)
      .map((activity) => activity.resource_id),
  );
  const calendarEvents = [
    ...(upcomingEventsResult.data ?? []),
    ...(recentEventsResult.data ?? []),
  ] as CalendarEvent[];
  const concerts = [
    ...(upcomingConcertsResult.data ?? []),
    ...(recentConcertsResult.data ?? []),
  ] as Project[];
  return buildOfflineSnapshotPayload({
    assignments,
    calendarEvents,
    concerts,
    generatedAt,
    pieces,
    recent,
    choirContext,
    upcoming,
    workedOnAssignmentIds,
    retentionByEnsemble,
  });
}

export function buildOfflineSnapshotPayload({
  assignments,
  calendarEvents = [],
  concerts = [],
  generatedAt,
  pieces,
  recent,
  choirContext,
  upcoming,
  workedOnAssignmentIds = new Set<string>(),
  retentionByEnsemble = new Map(),
}: Readonly<{
  assignments: PracticeAssignmentForOffline[];
  calendarEvents?: CalendarEvent[];
  concerts?: Project[];
  generatedAt: string;
  pieces: PieceForOffline[];
  recent: RehearsalForOffline[];
  choirContext: ChoirContext;
  upcoming: RehearsalForOffline[];
  workedOnAssignmentIds?: ReadonlySet<string>;
  retentionByEnsemble?: ReadonlyMap<string, NonNullable<OfflinePracticeAssignment["retentionPolicy"]>>;
}>) {
  assertEnsembleAudiences(
    upcoming,
    recent,
    assignments,
  );
  const data: OfflineChoirData = {
    calendarItems: toOfflineCalendarItems(
      calendarEvents,
      concerts,
    ),
    generatedAt,
    pieces: pieces.flatMap((piece) => {
      const ensembleIds = (piece.ensemble_pieces ?? [])
        .filter((association) => association.status === "active")
        .map((association) => association.ensemble_id);
      return ensembleIds.length > 0 ? [{
        composer: piece.composer,
        ensembleIds,
        id: piece.id,
        status: piece.status,
        tags: [piece.category].filter((tag): tag is string => Boolean(tag)),
        title: piece.title,
      }] : [];
    }),
    practiceAssignments: assignments
      .filter(
        (assignment) =>
          !assignment.pieces ||
          assignment.pieces.status === "in_progress" ||
          assignment.pieces.status === "ready",
      )
      .map((assignment) =>
        toOfflineAssignment(
          assignment,
          workedOnAssignmentIds.has(assignment.id),
          retentionByEnsemble.get(assignment.ensemble_id!),
        ),
      ),
    recentRehearsals: recent
      .map((rehearsal) => toOfflineRehearsal(rehearsal, true)),
    upcomingRehearsals: upcoming
      .map((rehearsal) => toOfflineRehearsal(rehearsal, false)),
  };

  return envelope(choirContext, generatedAt, data);
}

function rehearsalQuery(
  supabase: Awaited<ReturnType<typeof createClient>>,
) {
  return supabase
    .from("rehearsals")
    .select(rehearsalSelect)
    .is("member_hidden_at", null);
}

function envelope(
  choirContext: ChoirContext,
  generatedAt: string,
  data: OfflineChoirData,
): OfflineSnapshotEnvelope {
  return {
    schemaVersion: offlineSnapshotSchemaVersion,
    organizationId: choirContext.organizationId,
    partition: {
      membershipId: choirContext.membershipId,
      userId: choirContext.userId,
    },
    authority: {
      expiresAt: offlineAuthorityExpiresAt(
        generatedAt,
        choirContext.role === "guest"
          ? choirContext.guestAccessExpiresAt
          : null,
      ),
      validatedAt: generatedAt,
    },
    generatedAt,
    data,
  };
}

function emptyOfflineData(generatedAt: string): OfflineChoirData {
  return {
    calendarItems: [],
    generatedAt,
    pieces: [],
    practiceAssignments: [],
    recentRehearsals: [],
    upcomingRehearsals: [],
  };
}

function toOfflineCalendarItems(
  events: CalendarEvent[],
  concerts: Project[],
): OfflineCalendarItem[] {
  const eventItems = events
    .filter(
      (event) =>
        event.visibility === "members" &&
        !event.member_hidden_at,
    )
    .map((event): OfflineCalendarItem => ({
      description: event.description,
      endsAt: event.ends_at,
      id: event.id,
      isCancelled: event.is_cancelled,
      location: event.location,
      startsAt: event.starts_at,
      title: event.title,
      type: "event",
    }));
  const concertItems = concerts
    .filter(
      (concert) =>
        concert.is_published &&
        concert.starts_at !== null,
    )
    .map((concert): OfflineCalendarItem => ({
      description: concert.description,
      endsAt: null,
      id: concert.id,
      isCancelled: false,
      location: concert.location,
      startsAt: concert.starts_at!,
      title: concert.title,
      type: "concert",
    }));
  return [...eventItems, ...concertItems]
    .filter((item, index, items) => items.findIndex(
      (candidate) => candidate.type === item.type && candidate.id === item.id,
    ) === index)
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
}

function toOfflineAssignment(
  assignment: PracticeAssignmentForOffline,
  workedOn: boolean,
  retentionPolicy?: OfflinePracticeAssignment["retentionPolicy"],
): OfflinePracticeAssignment {
  return {
    ...(retentionPolicy ? { retentionPolicy } : {}),
    description: assignment.description,
    dueAt: assignment.due_at,
    ensembleId: assignment.ensemble_id!,
    id: assignment.id,
    pieceTitle: assignment.pieces?.title ?? null,
    title: assignment.title,
    audienceScope: assignment.audience_scope,
    audienceNames: audienceVoiceGroups(assignment).map((group) => group.name),
    workedOn,
  };
}

function toOfflineRehearsal(
  rehearsal: RehearsalForOffline,
  archive: boolean,
): OfflineRehearsal {
  return {
    archiveSummary: rehearsal.archive_summary,
    audienceNames: audienceVoiceGroups(rehearsal).map((group) => group.name),
    audienceScope: rehearsal.audience_scope,
    correctionNotes: rehearsal.correction_notes,
    endsAt: rehearsal.ends_at,
    ensembleId: rehearsal.ensemble_id!,
    homeworkNotes: rehearsal.homework_notes,
    id: rehearsal.id,
    isCancelled: rehearsal.is_cancelled,
    location: rehearsal.location,
    pieces: [...(rehearsal.rehearsal_pieces ?? [])]
      .filter((item) => item.pieces)
      .filter((item) => (archive ? item.actually_rehearsed === true : item.planned !== false))
      .sort(
        (a, b) =>
          (a.sort_order ?? 0) - (b.sort_order ?? 0) ||
          (a.pieces?.title ?? "").localeCompare(b.pieces?.title ?? "") ||
          (a.pieces?.id ?? "").localeCompare(b.pieces?.id ?? ""),
      )
      .map((item) => ({
        note: item.note,
        title: item.pieces!.title,
        workedOnNote: item.worked_on_note,
      })),
    plannedNotes: rehearsal.planned_notes ?? rehearsal.description,
    practiceSections: [...(rehearsal.rehearsal_practice_sections ?? [])]
      .sort(
        (a, b) =>
          (a.sort_order ?? 0) - (b.sort_order ?? 0) ||
          (a.practice_sections?.title ?? "").localeCompare(
            b.practice_sections?.title ?? "",
          ) ||
          (a.practice_sections?.id ?? "").localeCompare(
            b.practice_sections?.id ?? "",
          ),
      )
      .map((item) => item.practice_sections)
      .filter((section): section is NonNullable<typeof section> => Boolean(section?.pieces))
      .map((section) => ({
        endMeasure: section.end_measure,
        pieceTitle: section.pieces!.title,
        startMeasure: section.start_measure,
        title: section.title,
        audienceNames: [],
        audienceScope: "all",
      })),
    startsAt: rehearsal.starts_at,
    type: rehearsal.type,
    workedOnNotes: rehearsal.worked_on_notes,
  };
}

function assertEnsembleAudiences(
  upcoming: RehearsalForOffline[],
  recent: RehearsalForOffline[],
  assignments: PracticeAssignmentForOffline[],
) {
  const assertVoiceLinks = (
    links: EnsembleVoiceGroupLink[] | undefined,
    ensembleId?: string,
  ) => {
    for (const link of links ?? []) {
      if (
        (ensembleId !== undefined && link.ensemble_id !== ensembleId) ||
        (ensembleId !== undefined &&
          link.voice_groups?.ensemble_id !== ensembleId)
      ) {
        throw new Error("The offline snapshot contained a foreign audience row.");
      }
    }
  };

  for (const rehearsal of [...upcoming, ...recent]) {
    if (
      !rehearsal.ensemble_id
    ) {
      throw new Error("The offline snapshot contained a foreign rehearsal.");
    }
    assertVoiceLinks(rehearsal.rehearsal_voice_groups, rehearsal.ensemble_id);
  }

  for (const assignment of assignments) {
    if (
      !assignment.ensemble_id
    ) {
      throw new Error("The offline snapshot contained a foreign assignment.");
    }
    assertVoiceLinks(
      assignment.practice_assignment_voice_groups,
      assignment.ensemble_id,
    );
  }
}

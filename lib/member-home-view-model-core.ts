import type {
  Piece,
  PieceFile,
  PracticeAssignment,
  Profile,
  Project,
  Rehearsal,
  RehearsalType,
  UserPieceActivity,
  UserResourceActivity,
  VisibleVoiceGroupMember,
} from "@/types/database";
import {
  enabledFeaturesForRole,
  type EnabledFeatures,
} from "@/lib/features";
import {
  audienceVoiceGroups,
  type VoiceGroupAudienceLink,
} from "@/lib/voice-groups";
import type { ChoirRole } from "@/lib/access/choir-context";

export const MEMBER_HOME_LIMITS = {
  practiceItems: 3,
  voiceGroupMembers: 3,
} as const;

export type MemberHomeEnabledFeatures = EnabledFeatures;

export type MemberHomePracticeItem = {
  id: string;
  title: string;
  description: string | null;
  dueAt: string | null;
  audienceNames: string[];
  pieceTitle: string | null;
  rehearsalStartsAt: string | null;
  rehearsalType: RehearsalType | null;
  completed: boolean;
  href: string;
};

export type MemberHomeCurrentPiece = {
  id: string;
  title: string;
  slug: string;
  composer: string | null;
  category: string;
  projectTitles: string[];
  practiceNote: string | null;
  lastOpenedAt: string | null;
  availability: Array<
    "sheetMusic" | "musicXml" | "playback" | "practiceTask" | "notes"
  >;
  href: string;
};

export type MemberHomeRecentItem = {
  id: string;
  title: string;
  lastOpenedAt: string;
  href: string;
};

export type MemberHomePrimaryPractice = {
  kind: "assignment" | "recentPiece" | "currentPiece";
  title: string;
  supportingText: string | null;
  lastOpenedAt: string | null;
  href: string;
};

export type MemberHomeViewModel = {
  user: {
    displayName: string | null;
    voiceGroupName: string | null;
  };
  nextRehearsal: {
    id: string;
    type: RehearsalType;
    startsAt: string;
    endsAt: string | null;
    location: string | null;
    preparationText: string | null;
    isCancelled: boolean;
    audienceNames: string[];
    href: string;
  } | null;
  nextConcert: {
    id: string;
    title: string;
    startsAt: string;
    location: string | null;
    description: string | null;
    href: string;
  } | null;
  lastRehearsal: {
    id: string;
    type: RehearsalType;
    startsAt: string;
    endsAt: string | null;
    location: string | null;
    archiveSummary: string | null;
    workedOnNotes: string | null;
    correctionNotes: string | null;
    homeworkNotes: string | null;
    workedPieces: Array<{
      title: string;
      slug: string;
      note: string | null;
      href: string;
    }>;
    practiceSections: Array<{
      id: string;
      title: string;
      pieceTitle: string;
      audienceNames: string[];
      startMeasure: number | null;
      endMeasure: number | null;
      href: string;
    }>;
    practiceSectionOverflow: number;
    href: string;
  } | null;
  practiceItems: MemberHomePracticeItem[];
  openPracticeItemCount: number;
  currentPieces: MemberHomeCurrentPiece[];
  recentItem: MemberHomeRecentItem | null;
  primaryPractice: MemberHomePrimaryPractice | null;
  voiceGroup: {
    name: string | null;
    members: Array<{
      id: string;
      displayName: string | null;
      isCurrentUser: boolean;
    }>;
    memberOverflow: number;
    loadFailed: boolean;
    href: string;
  };
  enabledFeatures: MemberHomeEnabledFeatures;
};

export type MemberHomePieceSource = Pick<
  Piece,
  | "id"
  | "title"
  | "slug"
  | "composer"
  | "category"
  | "project"
  | "status"
  | "practice_note"
> & {
  piece_files?: Array<
    Pick<PieceFile, "file_type" | "is_sheet_music" | "is_musicxml_playback">
  >;
  project_pieces?: Array<{ projects: Pick<Project, "title"> | null }>;
};

export type MemberHomeAssignmentSource = PracticeAssignment & {
  pieces: Pick<Piece, "title" | "slug" | "status"> | null;
  rehearsals: Pick<Rehearsal, "starts_at" | "type"> | null;
  practice_assignment_voice_groups?: VoiceGroupAudienceLink[];
};

export type MemberHomeRehearsalSource = Rehearsal & {
  rehearsal_voice_groups?: VoiceGroupAudienceLink[];
};

export type MemberHomeLastRehearsalSource = Rehearsal & {
  rehearsal_pieces?: Array<{
    worked_on_note: string | null;
    actually_rehearsed: boolean | null;
    sort_order: number | null;
    pieces: Pick<Piece, "title" | "slug"> | null;
  }>;
  rehearsal_practice_sections?: Array<{
    sort_order: number | null;
    practice_sections: {
      id: string;
      title: string;
      start_measure: number | null;
      end_measure: number | null;
      pieces: Pick<Piece, "title" | "slug"> | null;
    } | null;
  }>;
};

export type MemberHomeSource = {
  buildHref: (
    segments: readonly string[],
    searchParams?: URLSearchParams,
    hash?: string,
  ) => string;
  buildRehearsalHref: (ensembleId: string, rehearsalId: string) => string;
  userId: string;
  profile: Pick<Profile, "display_name"> | null;
  role: ChoirRole;
  voiceGroupId: string | null;
  voiceGroupName: string | null;
  nextRehearsal: MemberHomeRehearsalSource | null;
  nextConcert: Project | null;
  lastRehearsal: MemberHomeLastRehearsalSource | null;
  pieces: MemberHomePieceSource[];
  assignments: MemberHomeAssignmentSource[];
  pieceActivity: UserPieceActivity[];
  resourceActivity: Array<Pick<UserResourceActivity, "resource_id" | "completed_at">>;
  voiceGroupMembers: VisibleVoiceGroupMember[];
  voiceGroupLoadFailed: boolean;
};

export function memberHomeEnabledFeatures(
  role: ChoirRole | null | undefined,
): MemberHomeEnabledFeatures {
  return enabledFeaturesForRole(role);
}

export function memberHomeLastRehearsalSections(
  rehearsal: MemberHomeViewModel["lastRehearsal"],
) {
  return {
    summary: Boolean(rehearsal?.archiveSummary),
    workedOn: Boolean(rehearsal?.workedPieces.length),
    practiceForNextTime: Boolean(
      rehearsal?.correctionNotes || rehearsal?.practiceSections.length,
    ),
    homework: Boolean(rehearsal?.homeworkNotes),
  };
}

export function buildMemberHomeViewModel(source: MemberHomeSource): MemberHomeViewModel {
  const completedAssignmentIds = new Set(
    source.resourceActivity
      .filter((item) => Boolean(item.completed_at))
      .map((item) => item.resource_id),
  );
  const currentAssignments = source.assignments.filter(
    (assignment) =>
      !assignment.piece_id ||
      !assignment.pieces ||
      assignment.pieces.status === "in_progress" ||
      assignment.pieces.status === "ready",
  );
  const assignmentPieceIds = new Set(
    currentAssignments
      .map((assignment) => assignment.piece_id)
      .filter((pieceId): pieceId is string => Boolean(pieceId)),
  );
  const activityByPieceId = new Map(
    source.pieceActivity.map((activity) => [activity.piece_id, activity]),
  );
  const piecesById = new Map(source.pieces.map((piece) => [piece.id, piece]));
  const allPracticeItems = currentAssignments
    .map((assignment): MemberHomePracticeItem => ({
      id: assignment.id,
      title: assignment.title,
      description: assignment.description,
      dueAt: assignment.due_at,
      audienceNames: audienceVoiceGroups(assignment).map((group) => group.name),
      pieceTitle: assignment.pieces?.title ?? null,
      rehearsalStartsAt: assignment.rehearsals?.starts_at ?? null,
      rehearsalType: assignment.rehearsals?.type ?? null,
      completed: completedAssignmentIds.has(assignment.id),
      href: assignment.pieces
        ? source.buildHref(
            ["pieces", assignment.pieces.slug],
            new URLSearchParams({ assignment: assignment.id }),
            `#assignment-${assignment.id}`,
          )
        : source.buildHref(["practice", "assignments", assignment.id]),
    }))
    .sort((a, b) => Number(a.completed) - Number(b.completed));
  const practiceItems = allPracticeItems.slice(0, MEMBER_HOME_LIMITS.practiceItems);
  const recentItem = source.pieceActivity
    .map((activity): MemberHomeRecentItem | null => {
      const piece = piecesById.get(activity.piece_id);

      if (!piece || !activity.last_opened_at) {
        return null;
      }

      return {
        id: piece.id,
        title: piece.title,
        lastOpenedAt: activity.last_opened_at,
        href: source.buildHref(["pieces", piece.slug]),
      };
    })
    .find((item): item is MemberHomeRecentItem => Boolean(item)) ?? null;
  const currentPieces = source.pieces
    .filter((piece) => piece.status === "in_progress")
    .map((piece): MemberHomeCurrentPiece => {
      const files = piece.piece_files ?? [];
      const availability: MemberHomeCurrentPiece["availability"] = [];

      if (files.some((file) => file.file_type === "pdf")) {
        availability.push("sheetMusic");
      }

      if (
        files.some(
          (file) => file.file_type === "musicxml" && file.is_sheet_music,
        )
      ) {
        availability.push("musicXml");
      }

      if (
        files.some(
          (file) =>
            file.file_type === "audio" ||
            (file.file_type === "musicxml" && file.is_musicxml_playback),
        )
      ) {
        availability.push("playback");
      }

      if (assignmentPieceIds.has(piece.id)) {
        availability.push("practiceTask");
      }

      if (piece.practice_note) {
        availability.push("notes");
      }

      const projectTitles =
        piece.project_pieces
          ?.map((item) => item.projects?.title)
          .filter((title): title is string => Boolean(title)) ?? [];

      return {
        id: piece.id,
        title: piece.title,
        slug: piece.slug,
        composer: piece.composer,
        category: piece.category,
        projectTitles: projectTitles.length > 0 ? projectTitles : piece.project ? [piece.project] : [],
        practiceNote: piece.practice_note,
        lastOpenedAt: activityByPieceId.get(piece.id)?.last_opened_at ?? null,
        availability,
        href: source.buildHref(["pieces", piece.slug]),
      };
    });
  const primaryAssignment = practiceItems.find((item) => !item.completed) ?? null;
  const primaryPractice: MemberHomePrimaryPractice | null = primaryAssignment
    ? {
        kind: "assignment",
        title: primaryAssignment.title,
        supportingText: primaryAssignment.pieceTitle ?? primaryAssignment.description,
        lastOpenedAt: null,
        href: primaryAssignment.href,
      }
    : recentItem
      ? {
          kind: "recentPiece",
          title: recentItem.title,
          supportingText: null,
          lastOpenedAt: recentItem.lastOpenedAt,
          href: recentItem.href,
        }
      : currentPieces[0]
        ? {
            kind: "currentPiece",
            title: currentPieces[0].title,
            supportingText: currentPieces[0].practiceNote ?? currentPieces[0].composer,
            lastOpenedAt: currentPieces[0].lastOpenedAt,
            href: currentPieces[0].href,
          }
        : null;

  return {
    user: {
      displayName: source.profile?.display_name ?? null,
      voiceGroupName: source.voiceGroupName,
    },
    nextRehearsal: source.nextRehearsal
      ? {
          id: source.nextRehearsal.id,
          type: source.nextRehearsal.type,
          startsAt: source.nextRehearsal.starts_at,
          endsAt: source.nextRehearsal.ends_at,
          location: source.nextRehearsal.location,
          preparationText:
            source.nextRehearsal.planned_notes ?? source.nextRehearsal.description,
          isCancelled: source.nextRehearsal.is_cancelled,
          audienceNames: audienceVoiceGroups(source.nextRehearsal).map(
            (group) => group.name,
          ),
          href: source.buildRehearsalHref(
            source.nextRehearsal.ensemble_id!,
            source.nextRehearsal.id,
          ),
        }
      : null,
    nextConcert:
      source.nextConcert?.starts_at
        ? {
            id: source.nextConcert.id,
            title: source.nextConcert.title,
            startsAt: source.nextConcert.starts_at,
            location: source.nextConcert.location,
            description: source.nextConcert.description,
            href: source.buildHref(["concerts", source.nextConcert.id]),
          }
        : null,
    lastRehearsal: buildLastRehearsal(
      source.lastRehearsal,
      source.buildHref,
      source.buildRehearsalHref,
    ),
    practiceItems,
    openPracticeItemCount: allPracticeItems.filter((item) => !item.completed).length,
    currentPieces,
    recentItem,
    primaryPractice,
    voiceGroup: buildVoiceGroup(source),
    enabledFeatures: memberHomeEnabledFeatures(source.role),
  };
}

function buildLastRehearsal(
  rehearsal: MemberHomeLastRehearsalSource | null,
  buildHref: MemberHomeSource["buildHref"],
  buildRehearsalHref: MemberHomeSource["buildRehearsalHref"],
) {
  if (!rehearsal) {
    return null;
  }

  const workedPieces = [...(rehearsal.rehearsal_pieces ?? [])]
    .filter((item) => item.actually_rehearsed === true && item.pieces)
    .sort(
      (a, b) =>
        (a.sort_order ?? 0) - (b.sort_order ?? 0) ||
        (a.pieces?.title ?? "").localeCompare(b.pieces?.title ?? "") ||
        (a.pieces?.slug ?? "").localeCompare(b.pieces?.slug ?? ""),
    );
  const practiceSections = [...(rehearsal.rehearsal_practice_sections ?? [])]
    .filter((item) => item.practice_sections?.pieces)
    .sort(
      (a, b) =>
        (a.sort_order ?? 0) - (b.sort_order ?? 0) ||
        (a.practice_sections?.title ?? "").localeCompare(
          b.practice_sections?.title ?? "",
        ) ||
        (a.practice_sections?.id ?? "").localeCompare(
          b.practice_sections?.id ?? "",
        ),
    );

  return {
    id: rehearsal.id,
    type: rehearsal.type,
    startsAt: rehearsal.starts_at,
    endsAt: rehearsal.ends_at,
    location: rehearsal.location,
    archiveSummary: rehearsal.archive_summary,
    workedOnNotes: rehearsal.worked_on_notes,
    correctionNotes: rehearsal.correction_notes,
    homeworkNotes: rehearsal.homework_notes,
    workedPieces: workedPieces.map((item) => ({
      title: item.pieces!.title,
      slug: item.pieces!.slug,
      note: item.worked_on_note,
      href: buildHref(["pieces", item.pieces!.slug]),
    })),
    practiceSections: practiceSections
      .slice(0, MEMBER_HOME_LIMITS.practiceItems)
      .map((item) => {
        const section = item.practice_sections!;
        const piece = section.pieces!;

        return {
          id: section.id,
          title: section.title,
          pieceTitle: piece.title,
          audienceNames: [],
          startMeasure: section.start_measure,
          endMeasure: section.end_measure,
          href: buildHref(
            ["pieces", piece.slug],
            undefined,
            `#passage-${section.id}`,
          ),
        };
      }),
    practiceSectionOverflow: Math.max(
      0,
      practiceSections.length - MEMBER_HOME_LIMITS.practiceItems,
    ),
    href: buildRehearsalHref(rehearsal.ensemble_id!, rehearsal.id),
  };
}

function buildVoiceGroup(source: MemberHomeSource): MemberHomeViewModel["voiceGroup"] {
  const members = source.voiceGroupLoadFailed ? [] : source.voiceGroupMembers;

  return {
    name: source.voiceGroupName,
    members: members.slice(0, MEMBER_HOME_LIMITS.voiceGroupMembers).map((member) => ({
      id: member.id,
      displayName: member.display_name,
      isCurrentUser: member.id === source.userId,
    })),
    memberOverflow: Math.max(0, members.length - MEMBER_HOME_LIMITS.voiceGroupMembers),
    loadFailed: source.voiceGroupLoadFailed,
    href: source.buildHref(["profile"]),
  };
}

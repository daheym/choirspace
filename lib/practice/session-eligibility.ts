import type { loadPracticeOverviewData, PracticeReadContext } from "./read-model";
import type { LearningResource } from "@/types/database";
import { CURRENT_PIECE_STATUSES, isPieceStatus, isMemberPieceAvailableInEnsemble, type PieceStatus } from "@/lib/pieces";
import { isVoiceAudienceVisibleToMember } from "@/lib/voice-groups";
import { filterVisiblePracticeSections } from "@/lib/practice-section-visibility";
import { sessionItem, learningPracticeType, type PracticeSessionItem } from "./session";

export function aggregateSessionCandidates(data: Awaited<ReturnType<typeof loadPracticeOverviewData>>, resources: readonly LearningResource[], context: Pick<PracticeReadContext, "memberVoiceGroupId" | "ensembleId">, statuses: readonly PieceStatus[] = CURRENT_PIECE_STATUSES, memberAudience = true): PracticeSessionItem[] {
  const pieces = (data.pieces ?? []).filter(piece => isPieceStatus(piece.status ?? "") && statuses.includes(piece.status as PieceStatus) && piece.is_visible !== false &&
    isMemberPieceAvailableInEnsemble(piece.status, (piece.ensemble_pieces ?? []).map(link => link.status)));
  const byId = new Map(pieces.map(piece => [piece.id, piece]));
  const result: PracticeSessionItem[] = [];
  const completedIds = new Set((data.resourceActivity ?? []).filter(row => row.completed_at).map(row => row.resource_id));
  const pieceStatus = (status: string | null) => status as PieceStatus;
  for (const assignment of data.assignments ?? []) {
    if (!assignment.is_active) continue;
    if (memberAudience && !isVoiceAudienceVisibleToMember(assignment, context.memberVoiceGroupId)) continue;
    const piece = assignment.piece_id ? byId.get(assignment.piece_id) : undefined;
    if (assignment.piece_id && !piece) continue;
    result.push(sessionItem("assignment", assignment.id, assignment.title, {
      pieceId: piece?.id, pieceSlug: piece?.slug,
      pieceStatus: piece ? pieceStatus(piece.status) : undefined,
      pieceTitle: piece?.title, pieceCategory: piece?.category,
      assignmentCompleted: completedIds.has(assignment.id), assignmentDueAt: assignment.due_at,
      practiceSectionId: assignment.practice_section_id ?? undefined,
      relevance: assignment.rehearsal_id === data.rehearsal?.id ? 2 :
        assignment.due_at && Date.parse(assignment.due_at) < Date.now() + 7 * 86400000 ? 1.5 : 1,
    }));
  }
  const sections = memberAudience ? filterVisiblePracticeSections(data.difficultPassages ?? [], { ...context, role: "member" }) : data.difficultPassages ?? [];
  for (const section of sections) {
    if (section.is_standalone === false) continue;
    const piece = section.piece_id ? byId.get(section.piece_id) : undefined;
    if (!piece) continue;
    result.push(sessionItem("passage", section.id, section.title, {
      pieceId: piece.id, pieceSlug: piece.slug, practiceSectionId: section.id,
      pieceStatus: pieceStatus(piece.status),
      pieceTitle: piece.title, pieceCategory: piece.category,
      relevance: result.some(item => item.pieceId === piece.id) ? 1.5 : 1,
    }));
  }
  for (const piece of pieces) {
    const hasMemberFile = piece.piece_files?.some(file => {
      if (!memberAudience) return true;
      const audience = file.ensemble_piece_file_audiences?.find(row => row.ensemble_id === context.ensembleId);
      return audience && isVoiceAudienceVisibleToMember({
        audience_scope: audience.audience_scope,
        voice_group_audience_links: audience.ensemble_piece_file_voice_groups,
      }, context.memberVoiceGroupId);
    });
    if (!(hasMemberFile || piece.practice_note?.trim())) continue;
    result.push(sessionItem("piece", piece.id, piece.title, { pieceId: piece.id, pieceSlug: piece.slug, pieceStatus: pieceStatus(piece.status),
      pieceTitle: piece.title, pieceCategory: piece.category,
      relevance: data.rehearsal?.rehearsal_pieces?.some(link => link.pieces?.slug === piece.slug) ? 1.5 : 1 }));
  }
  for (const resource of resources) {
    if (!resource.is_visible) continue;
    // The learning detail page also renders written instructions without an attachment.
    if (!(resource.description?.trim() || resource.file_path || resource.musicxml_file_path || resource.external_url || resource.youtube_video_id)) continue;
    const type = learningPracticeType(resource.category);
    result.push(sessionItem(type, resource.id, resource.title, { learningSlug: resource.slug, learningCategory: resource.category }));
  }
  return result;
}

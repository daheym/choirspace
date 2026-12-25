import { isVoiceAudienceVisibleToMember, type VoiceAudienceRecord } from "@/lib/voice-groups";
import { filterVisiblePracticeSections, type ContextualPracticeSection } from "@/lib/practice-section-visibility";

/** Practice relevance is independent of the caller's administrative access. */
export function filterPieceMemberAudience<T extends {
  signedFiles: VoiceAudienceRecord[];
  assignments: VoiceAudienceRecord[];
  sections: ContextualPracticeSection[];
}>(data: T, context: { ensembleId: string; memberVoiceGroupId: string | null }): T {
  return {
    ...data,
    signedFiles: data.signedFiles.filter(file => isVoiceAudienceVisibleToMember(file, context.memberVoiceGroupId)),
    assignments: data.assignments.filter(assignment => isVoiceAudienceVisibleToMember(assignment, context.memberVoiceGroupId)),
    sections: filterVisiblePracticeSections(data.sections, { ...context, role: "member" }),
  };
}

import type { PracticeSection } from "@/types/database";

export type ContextualPracticeSection = PracticeSection & {
  ensemble_practice_section_audiences?: Array<{
    audience_scope: string;
    ensemble_id: string;
    is_active: boolean;
    voice_group_audience_links?: Array<{
      voice_group_id: string;
    }>;
  }>;
};

export function filterVisiblePracticeSections<
  T extends ContextualPracticeSection,
>(
  sections: readonly T[],
  context: {
    ensembleId: string;
    memberVoiceGroupId: string | null;
    role: "owner" | "admin" | "member" | "guest";
  },
): T[] {
  return sections.filter((section) => {
    const audience = section.ensemble_practice_section_audiences?.find(
      (item) => item.ensemble_id === context.ensembleId && item.is_active,
    );
    if (!audience) return false;
    if (context.role === "owner" || context.role === "admin") return true;
    if (audience.audience_scope === "all") return true;

    return (audience.voice_group_audience_links ?? []).some(
      (link) => link.voice_group_id === context.memberVoiceGroupId,
    );
  });
}

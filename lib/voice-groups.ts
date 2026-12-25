import type {
  AudienceScope,
  RehearsalType,
  VoiceGroup,
} from "@/types/database";

export type VoiceGroupAudienceLink = {
  voice_group_id: string;
  voice_groups: Pick<
    VoiceGroup,
    "id" | "name" | "short_name" | "sort_order" | "is_active"
  > | null;
};

export type VoiceAudienceRecord = {
  audience_scope: AudienceScope;
  rehearsal_voice_groups?: VoiceGroupAudienceLink[];
  practice_assignment_voice_groups?: VoiceGroupAudienceLink[];
  voice_group_audience_links?: VoiceGroupAudienceLink[];
};

export function isAudienceScope(value: string): value is AudienceScope {
  return value === "all" || value === "selected";
}

export function validateVoiceAudience({
  audienceScope,
  rehearsalType,
  voiceGroupIds,
}: {
  audienceScope: AudienceScope;
  rehearsalType?: RehearsalType;
  voiceGroupIds: string[];
}) {
  const selectedIds = uniqueIds(voiceGroupIds);

  if (rehearsalType === "sectional" && audienceScope !== "selected") {
    return { error: "sectional_requires_selected" as const, selectedIds };
  }

  if (audienceScope === "selected" && selectedIds.length === 0) {
    return { error: "selected_requires_group" as const, selectedIds };
  }

  return {
    audienceScope,
    selectedIds: audienceScope === "selected" ? selectedIds : [],
  };
}

export function uniqueIds(values: string[]) {
  return Array.from(new Set(values.filter(isUuid)));
}

export function audienceVoiceGroups(record: VoiceAudienceRecord) {
  const links =
    record.rehearsal_voice_groups ??
    record.practice_assignment_voice_groups ??
    record.voice_group_audience_links ??
    [];

  return links
    .flatMap((link) => (link.voice_groups ? [link.voice_groups] : []))
    .sort(
      (a, b) =>
        a.sort_order - b.sort_order ||
        a.name.localeCompare(b.name) ||
        a.id.localeCompare(b.id),
    );
}

export function audienceVoiceGroupIds(record: VoiceAudienceRecord) {
  return audienceVoiceGroups(record).map((voiceGroup) => voiceGroup.id);
}

export function voiceAudienceLabel(
  record: VoiceAudienceRecord,
  allLabel: string,
) {
  if (record.audience_scope === "all") {
    return allLabel;
  }

  const names = audienceVoiceGroups(record).map(
    (voiceGroup) => voiceGroup.short_name?.trim() || voiceGroup.name,
  );

  return names.length > 0 ? names.join(", ") : allLabel;
}

export function isVoiceAudienceVisible({
  audienceScope,
  isAdmin,
  memberVoiceGroupId,
  selectedVoiceGroupIds,
}: {
  audienceScope: AudienceScope;
  isAdmin: boolean;
  memberVoiceGroupId: string | null;
  selectedVoiceGroupIds: string[];
}) {
  return (
    isAdmin ||
    audienceScope === "all" ||
    (memberVoiceGroupId !== null &&
      selectedVoiceGroupIds.includes(memberVoiceGroupId))
  );
}

export function isVoiceAudienceVisibleToMember(
  record: VoiceAudienceRecord,
  memberVoiceGroupId: string | null,
) {
  return isVoiceAudienceVisible({
    audienceScope: record.audience_scope,
    isAdmin: false,
    memberVoiceGroupId,
    selectedVoiceGroupIds: audienceVoiceGroupIds(record),
  });
}

export function selectableVoiceGroups(
  voiceGroups: VoiceGroup[],
  selectedIds: string[] = [],
) {
  const selected = new Set(selectedIds);

  return voiceGroups.filter(
    (voiceGroup) => voiceGroup.is_active || selected.has(voiceGroup.id),
  );
}

function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  );
}

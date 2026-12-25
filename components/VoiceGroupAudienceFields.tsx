"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import type { AudienceScope, VoiceGroup } from "@/types/database";
import { selectableVoiceGroups } from "@/lib/voice-groups";

export function VoiceGroupAudienceFields({
  defaultScope = "all",
  fieldNames = {
    audienceScope: "audience_scope",
    voiceGroupIds: "voice_group_ids",
  },
  legend,
  selectedVoiceGroupIds = [],
  sectional = false,
  voiceGroups,
}: {
  defaultScope?: AudienceScope;
  fieldNames?: Readonly<{
    audienceScope: string;
    voiceGroupIds: string;
  }>;
  legend?: string;
  selectedVoiceGroupIds?: string[];
  sectional?: boolean;
  voiceGroups: VoiceGroup[];
}) {
  const t = useTranslations("voiceGroups.audience");
  const helpId = useId();
  const [scope, setScope] = useState<AudienceScope>(defaultScope);
  const effectiveScope: AudienceScope = sectional ? "selected" : scope;
  const options = selectableVoiceGroups(voiceGroups, selectedVoiceGroupIds);

  return (
    <fieldset
      aria-describedby={helpId}
      className="space-y-3 rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface-muted)] p-4"
    >
      <legend className="px-1 text-sm font-semibold text-[var(--workspace-text)]">
        {legend ? `${t("legend")}: ${legend}` : t("legend")}
      </legend>
      <p className="text-sm leading-6 text-[var(--workspace-text-muted)]" id={helpId}>
        {sectional ? t("sectionalHint") : t("hint")}
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="flex min-h-11 items-center gap-3 rounded-lg border border-[var(--workspace-border)] bg-[var(--workspace-surface)] px-3 py-2 text-sm font-semibold">
          <input
            checked={effectiveScope === "all"}
            disabled={sectional}
            name={fieldNames.audienceScope}
            onChange={() => setScope("all")}
            type="radio"
            value="all"
          />
          {t("all")}
        </label>
        <label className="flex min-h-11 items-center gap-3 rounded-lg border border-[var(--workspace-border)] bg-[var(--workspace-surface)] px-3 py-2 text-sm font-semibold">
          <input
            checked={effectiveScope === "selected"}
            name={fieldNames.audienceScope}
            onChange={() => setScope("selected")}
            type="radio"
            value="selected"
          />
          {t("selected")}
        </label>
      </div>
      {sectional ? (
        <input
          name={fieldNames.audienceScope}
          type="hidden"
          value="selected"
        />
      ) : null}
      {effectiveScope === "selected" ? (
        options.length > 0 ? (
          <div className="grid gap-2 sm:grid-cols-2">
            {options.map((voiceGroup) => (
              <label
                className="flex min-h-11 items-start gap-3 rounded-lg border border-[var(--workspace-border)] bg-[var(--workspace-surface)] px-3 py-2 text-sm"
                key={voiceGroup.id}
              >
                <input
                  className="mt-1"
                  defaultChecked={selectedVoiceGroupIds.includes(voiceGroup.id)}
                  name={fieldNames.voiceGroupIds}
                  type="checkbox"
                  value={voiceGroup.id}
                />
                <span>
                  <span className="font-semibold text-[var(--workspace-text)]">
                    {voiceGroup.name}
                  </span>
                  {!voiceGroup.is_active ? (
                    <span className="ml-2 rounded-full bg-slate-200 px-2 py-0.5 text-xs font-semibold text-slate-700">
                      {t("inactive")}
                    </span>
                  ) : null}
                </span>
              </label>
            ))}
          </div>
        ) : (
          <p className="rounded-lg border border-dashed border-[var(--workspace-border-strong)] px-3 py-4 text-sm text-[var(--workspace-text-muted)]">
            {t("empty")}
          </p>
        )
      ) : null}
    </fieldset>
  );
}

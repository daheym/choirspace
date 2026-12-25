"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import type {
  EnsembleAssignmentInput,
  OnboardingEnsembleOption,
} from "@/lib/member-onboarding";
import type { UserRole } from "@/types/database";

export function EnsembleAssignmentFields({
  disabled = false,
  ensembles,
  initialAssignments = [],
  role,
}: {
  disabled?: boolean;
  ensembles: readonly OnboardingEnsembleOption[];
  initialAssignments?: readonly EnsembleAssignmentInput[];
  role: UserRole;
}) {
  const t = useTranslations("admin.memberOnboarding");
  const participantRole = role === "member" || role === "guest";
  const onlyEnsemble = ensembles.length === 1 ? ensembles[0] : null;
  const [selected, setSelected] = useState<Record<string, string | null>>(() => {
    const initial = Object.fromEntries(
      initialAssignments.map((assignment) => [
        assignment.ensembleId,
        assignment.voiceGroupId,
      ]),
    );
    if (onlyEnsemble && participantRole && !Object.hasOwn(initial, onlyEnsemble.id)) {
      initial[onlyEnsemble.id] = null;
    }
    return initial;
  });

  const assignments = useMemo(
    () =>
      ensembles.flatMap((ensemble) =>
        Object.hasOwn(selected, ensemble.id)
          ? [{
              ensembleId: ensemble.id,
              voiceGroupId: selected[ensemble.id] ?? null,
            }]
          : [],
      ),
    [ensembles, selected],
  );

  function setParticipating(ensembleId: string, participating: boolean) {
    setSelected((current) => {
      const next = { ...current };
      if (participating) next[ensembleId] = next[ensembleId] ?? null;
      else delete next[ensembleId];
      return next;
    });
  }

  function setVoiceGroup(ensembleId: string, voiceGroupId: string) {
    setSelected((current) => ({
      ...current,
      [ensembleId]: voiceGroupId || null,
    }));
  }

  return (
    <fieldset className="min-w-0 space-y-3 [overflow-wrap:anywhere] rounded-lg border border-[var(--workspace-border)] bg-[var(--workspace-surface-muted)] p-4">
      <legend className="px-1 text-sm font-semibold text-[var(--workspace-text)]">
        {t("ensembleAssignments")}
      </legend>
      <input
        name="ensemble_assignments"
        type="hidden"
        value={JSON.stringify(assignments)}
      />

      {ensembles.length === 0 ? (
        <p className="text-sm text-[var(--workspace-text-muted)]">
          {t("noActiveEnsembles")}
        </p>
      ) : null}

      {onlyEnsemble && participantRole ? (
        <div className="space-y-2">
          <p className="text-sm font-semibold text-[var(--workspace-text)]">
            {t("singleEnsembleAutomatic", { ensemble: onlyEnsemble.name })}
          </p>
          <VoiceGroupSelect
            disabled={disabled}
            ensemble={onlyEnsemble}
            value={selected[onlyEnsemble.id] ?? ""}
            onChange={(value) => setVoiceGroup(onlyEnsemble.id, value)}
          />
        </div>
      ) : (
        <div className="space-y-3">
          {ensembles.map((ensemble) => {
            const isSelected = Object.hasOwn(selected, ensemble.id);
            return (
              <div
                className="space-y-2 rounded-lg border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-3"
                key={ensemble.id}
              >
                <label className="flex items-center gap-2 text-sm font-semibold text-[var(--workspace-text)]">
                  <input
                    checked={isSelected}
                    disabled={disabled}
                    onChange={(event) =>
                      setParticipating(ensemble.id, event.target.checked)
                    }
                    type="checkbox"
                  />
                  {ensemble.name}
                </label>
                {isSelected ? (
                  <VoiceGroupSelect
                    disabled={disabled}
                    ensemble={ensemble}
                    value={selected[ensemble.id] ?? ""}
                    onChange={(value) => setVoiceGroup(ensemble.id, value)}
                  />
                ) : null}
              </div>
            );
          })}
          {participantRole && ensembles.length > 1 ? (
            <p className="text-xs text-[var(--workspace-text-muted)]">
              {t("multipleEnsemblesRequired")}
            </p>
          ) : (
            <p className="text-xs text-[var(--workspace-text-muted)]">
              {t("adminEnsemblesOptional")}
            </p>
          )}
        </div>
      )}
    </fieldset>
  );
}

function VoiceGroupSelect({
  disabled,
  ensemble,
  onChange,
  value,
}: {
  disabled: boolean;
  ensemble: OnboardingEnsembleOption;
  onChange: (value: string) => void;
  value: string;
}) {
  const t = useTranslations("admin.memberOnboarding");
  return (
    <label className="grid grid-cols-1 gap-1 text-sm font-semibold">
      <span>{t("voiceGroupForEnsemble", { ensemble: ensemble.name })}</span>
      <select
        className="min-h-10 w-full min-w-0 rounded-lg border border-[var(--workspace-border-strong)] bg-[var(--workspace-surface)] px-3 text-sm"
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        value={value}
      >
        <option value="">{t("noVoiceGroup")}</option>
        {ensemble.voiceGroups.map((voiceGroup) => (
          <option key={voiceGroup.id} value={voiceGroup.id}>
            {voiceGroup.name}
          </option>
        ))}
      </select>
    </label>
  );
}

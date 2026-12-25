"use client";

import { useTranslations } from "next-intl";
import {
  type MusicXmlZoomPercent,
  musicXmlZoomOptions,
} from "@/components/osmdOptions";

type MusicXmlZoomControlProps = {
  value: MusicXmlZoomPercent;
  onChange: (value: MusicXmlZoomPercent) => void;
};

export function MusicXmlZoomControl({
  value,
  onChange,
}: MusicXmlZoomControlProps) {
  const t = useTranslations("practice.exerciseViewer");

  return (
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
      <span className="text-sm font-semibold text-[var(--workspace-text)]">
        {t("notationZoom")}
      </span>
      <div
        aria-label={t("notationZoom")}
        className="grid grid-cols-3 rounded-lg border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-1 shadow-sm"
        role="group"
      >
        {musicXmlZoomOptions.map((option) => {
          const selected = option === value;

          return (
            <button
              aria-pressed={selected}
              className={`min-h-11 min-w-14 rounded-md px-3 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--workspace-focus)] ${
                selected
                  ? "bg-[var(--workspace-accent)] text-[var(--workspace-on-accent)] shadow-sm"
                  : "text-[var(--workspace-text)] hover:bg-[var(--workspace-surface-muted)]"
              }`}
              key={option}
              onClick={() => onChange(option)}
              type="button"
            >
              {t("notationZoomPercent", { percent: option })}
            </button>
          );
        })}
      </div>
    </div>
  );
}

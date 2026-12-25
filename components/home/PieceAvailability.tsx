import { WorkspaceIcon } from "@/components/workspace/WorkspaceIcon";
import type { MemberHomeCurrentPiece } from "@/lib/member-home-view-model-core";

const availabilityIcons = {
  sheetMusic: "fileText",
  musicXml: "music",
  playback: "headphones",
  practiceTask: "target",
  notes: "bookOpen",
} as const;

export function PieceAvailability({
  availability,
  labels,
}: {
  availability: MemberHomeCurrentPiece["availability"];
  labels: Record<MemberHomeCurrentPiece["availability"][number], string>;
}) {
  if (availability.length === 0) {
    return null;
  }

  return (
    <ul className="flex flex-wrap gap-1.5">
      {availability.map((item) => (
        <li
          className="inline-flex items-center gap-1 rounded-full border border-[var(--workspace-border)] bg-[var(--workspace-surface-muted)] px-2 py-1 text-[0.68rem] font-semibold text-[var(--workspace-text-muted)]"
          key={item}
        >
          <WorkspaceIcon className="size-3" name={availabilityIcons[item]} />
          {labels[item]}
        </li>
      ))}
    </ul>
  );
}

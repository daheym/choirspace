"use client";

import { useFormatter, useTranslations } from "next-intl";
import type { OfflinePracticeAssignment as Assignment } from "@/lib/pwa";

export function OfflinePracticeAssignment({ assignment }: { assignment: Assignment }) {
  const audience = useTranslations("voiceGroups.audience");
  const format = useFormatter();
  return <article className="p-4">
    <h3 className="font-semibold text-[var(--workspace-text)]">{assignment.title}</h3>
    {assignment.pieceTitle ? <p className="mt-1 text-sm font-medium">{assignment.pieceTitle}</p> : null}
    {assignment.description ? <p className="mt-2 whitespace-pre-line text-sm leading-6 text-[var(--workspace-text-muted)]">{assignment.description}</p> : null}
    <p className="mt-2 text-sm text-[var(--workspace-text-muted)]">{assignment.audienceScope === "all" ? audience("all") : assignment.audienceNames.join(", ")}</p>
    {assignment.dueAt ? <p className="text-sm text-[var(--workspace-text-muted)]">{format.dateTime(new Date(assignment.dueAt), { dateStyle: "medium", timeStyle: "short" })}</p> : null}
  </article>;
}

import type { ChoirRole } from "@/lib/access/choir-context";

export type EnabledFeatures = {
  practice: boolean;
  pieces: boolean;
  learning: boolean;
  calendar: boolean;
  rehearsals: boolean;
  concerts: boolean;
};

export function enabledFeaturesForRole(
  role: ChoirRole | null | undefined,
): EnabledFeatures {
  const hasMemberAccess = role !== "guest";

  return {
    practice: hasMemberAccess,
    pieces: hasMemberAccess,
    learning: hasMemberAccess,
    calendar: hasMemberAccess,
    rehearsals: hasMemberAccess,
    concerts: true,
  };
}

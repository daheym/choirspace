import "server-only";

export const musicXmlPlaybackRolloutStates = [
  "disabled",
  "general",
] as const;

export type MusicXmlPlaybackRolloutState =
  (typeof musicXmlPlaybackRolloutStates)[number];

export const musicXmlScoreFollowingRolloutStates = [
  "disabled",
  "admin_preview",
  "general",
] as const;

export type MusicXmlScoreFollowingRolloutState =
  (typeof musicXmlScoreFollowingRolloutStates)[number];

type MusicXmlPlaybackEligibilityInput = Readonly<{
  isAdmin: boolean;
  isMusicXmlPlayback: boolean;
  organizationId: string;
  userId: string;
}>;

export function musicXmlPlaybackRolloutState(
  value = process.env.MUSICXML_PLAYBACK_ROLLOUT,
): MusicXmlPlaybackRolloutState {
  return musicXmlPlaybackRolloutStates.includes(
    value as MusicXmlPlaybackRolloutState,
  )
    ? (value as MusicXmlPlaybackRolloutState)
    : "general";
}

export function isMusicXmlPlaybackEligible(
  input: MusicXmlPlaybackEligibilityInput,
  options: Readonly<{
    rollout?: string;
  }> = {},
) {
  if (!input.isMusicXmlPlayback) return false;
  const rollout = musicXmlPlaybackRolloutState(options.rollout);
  return rollout === "general";
}

export function musicXmlScoreFollowingRolloutState(
  value = process.env.MUSICXML_SCORE_FOLLOWING_ROLLOUT,
): MusicXmlScoreFollowingRolloutState {
  return musicXmlScoreFollowingRolloutStates.includes(
    value as MusicXmlScoreFollowingRolloutState,
  )
    ? (value as MusicXmlScoreFollowingRolloutState)
    : value === undefined ? "general" : "disabled";
}

export function isMusicXmlScoreFollowingEligible(
  input: Readonly<{ isAdmin: boolean }>,
  options: Readonly<{ rollout?: string }> = {},
) {
  const rollout = musicXmlScoreFollowingRolloutState(options.rollout);
  return rollout === "general" ||
    (rollout === "admin_preview" && input.isAdmin);
}

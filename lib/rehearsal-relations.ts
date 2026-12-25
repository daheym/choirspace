/**
 * Canonical PostgREST relationship hints for the Rehearsal audience graph.
 *
 * Until I3B retires the legacy two-column foreign keys, PostgREST sees two
 * possible paths for both embeds. Naming the exact canonical constraints keeps
 * runtime reads deterministic before and after retirement.
 */
export const REHEARSAL_VOICE_GROUPS_RELATION =
  "rehearsal_voice_groups!rehearsal_voice_groups_organization_ensemble_rehearsal_fkey";

export const REHEARSAL_VOICE_GROUP_RELATION =
  "voice_groups!rehearsal_voice_groups_organization_ensemble_voice_group_fkey";

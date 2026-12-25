export type ConcertAudience = {
  project_ensembles: { ensembles: { name: string; status: string } | null }[];
};

export function concertAudienceNames(concert?: ConcertAudience) {
  return (concert?.project_ensembles ?? [])
    .flatMap(({ ensembles }) => ensembles?.status === "active" ? [ensembles.name] : [])
    .sort((a, b) => a.localeCompare(b))
    .join(", ");
}

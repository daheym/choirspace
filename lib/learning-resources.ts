export function learningResourceHasPdf(resourceType?: string | null) {
  return resourceType === "pdf" || resourceType === "pdf_youtube";
}

export function learningResourceHasYouTube(resourceType?: string | null) {
  return (
    resourceType === "youtube" ||
    resourceType === "pdf_youtube" ||
    learningResourceIsMusicXmlExercise(resourceType)
  );
}

export function learningResourceIsMusicXmlExercise(resourceType?: string | null) {
  return resourceType === "musicxml_exercise";
}

export function learningResourceSupportsPdf(resourceType?: string | null) {
  return learningResourceHasPdf(resourceType) || learningResourceIsMusicXmlExercise(resourceType);
}

export function learningResourceRequiresYouTube(resourceType?: string | null) {
  return resourceType === "youtube" || resourceType === "pdf_youtube";
}

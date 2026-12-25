export function resourceTypeMessageId(resourceType?: string | null) {
  switch (resourceType) {
    case "pdf_youtube":
      return "admin.resourceTypes.pdfYoutube";
    case "youtube":
      return "admin.resourceTypes.youtube";
    case "external_link":
      return "admin.resourceTypes.externalLink";
    case "article":
      return "admin.resourceTypes.article";
    case "exercise":
      return "admin.resourceTypes.exercise";
    case "musicxml_exercise":
      return "admin.musicXmlExercise";
    default:
      return "admin.resourceTypes.pdf";
  }
}

export type PdfAnnotationEditorScope = Readonly<{
  apiUrl: string | null;
  organizationId: string | null;
  pieceFileId: string;
  readOnly: boolean;
  userId: string | null;
}>;

export function pdfAnnotationEditorScopeKey(
  scope: PdfAnnotationEditorScope,
) {
  return JSON.stringify([
    scope.organizationId,
    scope.userId,
    scope.pieceFileId,
    scope.apiUrl,
    scope.readOnly,
  ]);
}

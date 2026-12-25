import type { PdfAnnotation } from "@/lib/pdf-annotations/model";

export type PdfAnnotationOperation = Readonly<
  | { annotation: PdfAnnotation; kind: "create" }
  | { annotation: PdfAnnotation; kind: "delete" }
>;

export type PdfAnnotationHistory = Readonly<{
  annotations: readonly PdfAnnotation[];
  redoStack: readonly PdfAnnotationOperation[];
  undoStack: readonly PdfAnnotationOperation[];
}>;

export function initialPdfAnnotationHistory(
  annotations: readonly PdfAnnotation[],
): PdfAnnotationHistory {
  return { annotations, redoStack: [], undoStack: [] };
}

export function performPdfAnnotationOperation(
  history: PdfAnnotationHistory,
  operation: PdfAnnotationOperation,
): PdfAnnotationHistory {
  return {
    annotations: applyPdfAnnotationOperation(history.annotations, operation),
    redoStack: [],
    undoStack: [...history.undoStack, operation],
  };
}

export function undoPdfAnnotationOperation(history: PdfAnnotationHistory) {
  const operation = history.undoStack[history.undoStack.length - 1];
  if (!operation) return { history, persistence: null };
  const persistence = inversePdfAnnotationOperation(operation);
  return {
    history: {
      annotations: applyPdfAnnotationOperation(
        history.annotations,
        persistence,
      ),
      redoStack: [...history.redoStack, operation],
      undoStack: history.undoStack.slice(0, -1),
    },
    persistence,
  };
}

export function redoPdfAnnotationOperation(history: PdfAnnotationHistory) {
  const operation = history.redoStack[history.redoStack.length - 1];
  if (!operation) return { history, persistence: null };
  return {
    history: {
      annotations: applyPdfAnnotationOperation(history.annotations, operation),
      redoStack: history.redoStack.slice(0, -1),
      undoStack: [...history.undoStack, operation],
    },
    persistence: operation,
  };
}

export function applyPdfAnnotationOperation(
  annotations: readonly PdfAnnotation[],
  operation: PdfAnnotationOperation,
) {
  if (operation.kind === "delete") {
    return annotations.filter(
      (annotation) => annotation.id !== operation.annotation.id,
    );
  }
  return [
    ...annotations.filter(
      (annotation) => annotation.id !== operation.annotation.id,
    ),
    operation.annotation,
  ].sort(comparePdfAnnotations);
}

export function inversePdfAnnotationOperation(
  operation: PdfAnnotationOperation,
): PdfAnnotationOperation {
  return {
    annotation: operation.annotation,
    kind: operation.kind === "create" ? "delete" : "create",
  };
}

function comparePdfAnnotations(left: PdfAnnotation, right: PdfAnnotation) {
  return left.pageNumber - right.pageNumber ||
    left.createdAt.localeCompare(right.createdAt) ||
    left.id.localeCompare(right.id);
}

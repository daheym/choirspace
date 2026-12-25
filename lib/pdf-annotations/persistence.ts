import type { PdfAnnotationOperation } from "@/lib/pdf-annotations/history";
import { annotationLayerType } from "@/lib/pdf-annotations/model";

export const PDF_ANNOTATION_SAVE_TIMEOUT_MS = 20_000;

export async function persistPdfAnnotationOperation(
  operation: PdfAnnotationOperation,
  apiUrl: string,
) {
  if (!navigator.onLine) throw new Error("pdf_annotations_read_only");
  const body = operation.kind === "create"
    ? JSON.stringify({
        layerType: annotationLayerType(operation.annotation),
        annotationType: operation.annotation.annotationType,
        geometry: operation.annotation.geometry,
        id: operation.annotation.id,
        pageNumber: operation.annotation.pageNumber,
        style: operation.annotation.style,
      })
    : null;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), PDF_ANNOTATION_SAVE_TIMEOUT_MS);
  const url = operation.kind === "create" ? apiUrl : `${apiUrl}/${operation.annotation.id}`;
  const options: RequestInit = {
    body,
    cache: "no-store",
    credentials: "same-origin",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    keepalive: body === null || new TextEncoder().encode(body).byteLength <= 60_000,
    method: operation.kind === "create" ? "POST" : "DELETE",
    signal: controller.signal,
  };
  let status: number | null = null;
  try {
    let response: Response;
    try {
      response = await fetch(url, options);
    } catch (error) {
      // The keepalive quota is shared with other requests in the document.
      // A foreground retry must not be stuck using the same exhausted quota.
      // Both endpoints are idempotent for the original annotation UUID.
      if (!options.keepalive || controller.signal.aborted || !(error instanceof TypeError)) {
        throw error;
      }
      response = await fetch(url, { ...options, keepalive: false });
    }
    status = response.status;
    // Finish reading the response within the same timeout. Headers alone do not
    // guarantee that the transport has finished or released its keepalive quota.
    await response.text();
    const expectedStatus = operation.kind === "create" ? 201 : 204;
    if (response.redirected || response.status !== expectedStatus) {
      throw new Error(`pdf_annotation_persistence_failed:${response.status}`);
    }
  } catch (error) {
    // Keep diagnostics useful without logging private marks, target URLs or IDs.
    console.warn("[pdf-annotations] save_failed", {
      operation: operation.kind,
      reason: controller.signal.aborted ? "timeout" : status === null ? "network" : "response",
      status,
    });
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

type Mutation = Readonly<{ apiUrl: string; operation: PdfAnnotationOperation }>;

// Keep failed operations at the head of the queue. Sending later undo/delete
// operations first and appending a failed create on retry can resurrect a mark.
type QueueObserver = Readonly<{
  onChange: (pendingCount: number, failedCount: number) => void;
  onFailure: () => void;
}>;

export function createPdfAnnotationPersistenceQueue() {
  const mutations: Mutation[] = [];
  let running = false;
  let blocked = false;
  let observer: QueueObserver | null = null;

  const publish = () => observer?.onChange(blocked ? 0 : mutations.length, blocked ? mutations.length : 0);
  const drain = async () => {
    if (running || blocked) return;
    running = true;
    try {
      while (mutations.length > 0 && !blocked) {
        const mutation = mutations[0];
        try {
          await persistPdfAnnotationOperation(mutation.operation, mutation.apiUrl);
          mutations.shift();
          publish();
        } catch {
          blocked = true;
          publish();
          observer?.onFailure();
        }
      }
    } finally {
      running = false;
    }
  };
  return {
    subscribe(next: QueueObserver) {
      observer = next;
      publish();
      return () => { observer = null; };
    },
    enqueue(operation: PdfAnnotationOperation, apiUrl: string) {
      mutations.push({ apiUrl, operation });
      publish();
      void drain();
    },
    hasFailed: () => blocked,
    retry() {
      if (!blocked) return;
      blocked = false;
      publish();
      void drain();
    },
  };
}

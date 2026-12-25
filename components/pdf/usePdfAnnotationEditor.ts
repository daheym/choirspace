"use client";

import { useCallback, useEffect, useRef, useState, type SetStateAction } from "react";
import {
  initialPdfAnnotationHistory,
  performPdfAnnotationOperation,
  redoPdfAnnotationOperation,
  undoPdfAnnotationOperation,
  type PdfAnnotationHistory,
  type PdfAnnotationOperation,
} from "@/lib/pdf-annotations/history";
import {
  ANNOTATION_GROUP_IDLE_MS,
  ANNOTATION_GROUP_MAX_DURATION_MS,
  appendToPendingAnnotationGroup,
  canAppendToPendingAnnotationGroup,
  pendingAnnotationGroupReachedDurationLimit,
  pendingAnnotationGroupToAnnotation,
  startPendingAnnotationGroup,
  type AnnotationGroupSegmentInput,
  type PendingAnnotationGroup,
} from "@/lib/pdf-annotations/grouping";
import {
  defaultPdfAnnotationStyle,
  annotationLayerType,
  type PdfAnnotationLayerType,
  isPdfAnnotationCreateInput,
  normalizePdfAnnotationGeometry,
  simplifyPdfAnnotationPoints,
  type PdfAnnotation,
  type PdfAnnotationPoint,
  type PdfAnnotationStyle,
  type PdfAnnotationType,
} from "@/lib/pdf-annotations/model";
import { createPdfAnnotationPersistenceQueue } from "@/lib/pdf-annotations/persistence";
import { pdfAnnotationEditorScopeKey } from "@/lib/pdf-annotations/editor-scope";
import { useUnsavedChangesWarning } from "@/lib/use-unsaved-changes-warning";

export type PdfAnnotationTool =
  | "navigate"
  | "pen"
  | "highlight"
  | "erase";

type LoadStatus = "loading" | "ready" | "read_only" | "load_failed";

export type PdfAnnotationStrokeStartInput = Readonly<{
  annotationType: PdfAnnotationType;
  pageNumber: number;
  point: PdfAnnotationPoint;
  startedAtMs: number;
  style: PdfAnnotationStyle;
}>;

export type PdfAnnotationStrokeCompleteInput = Readonly<{
  annotationType: PdfAnnotationType;
  completedAtMs: number;
  pageNumber: number;
  points: readonly PdfAnnotationPoint[];
  startedAtMs: number;
  style: PdfAnnotationStyle;
}>;

type PendingAnnotationEntry = Readonly<{
  apiUrl: string;
  group: PendingAnnotationGroup;
}>;

export function usePdfAnnotationEditor({
  activePageNumber,
  initialCanEditShared = false,
  apiUrl,
  initialAnnotations,
  organizationId,
  pieceFileId,
  readOnly,
  unsavedWarning,
  userId,
}: Readonly<{
  activePageNumber: number;
  initialCanEditShared?: boolean;
  apiUrl: string | null;
  initialAnnotations: readonly PdfAnnotation[];
  organizationId: string | null;
  pieceFileId: string;
  readOnly: boolean;
  unsavedWarning: string;
  userId: string | null;
}>) {
  const [histories, setHistories] = useState(() => layerHistories(initialAnnotations));
  const historiesRef = useRef(histories);
  const [editingTarget, setEditingTarget] = useState<PdfAnnotationLayerType>("personal");
  const [visibility, setVisibility] = useState({ personal: true, shared: false });
  const [canEditShared, setCanEditShared] = useState(initialCanEditShared);
  const [online, setOnline] = useState(() => navigator.onLine);
  const [sharedNotice, setSharedNotice] = useState(false);
  const history = histories[editingTarget];
  const [loadStatus, setLoadStatus] = useState<LoadStatus>(
    readOnly || !apiUrl ? "read_only" : "ready",
  );
  const [tool, setTool] = useState<PdfAnnotationTool>("navigate");
  const [layerStyles, setLayerStyles] = useState(() => ({
    personal: { highlight: defaultPdfAnnotationStyle("highlight"), pen: defaultPdfAnnotationStyle("pen") },
    shared: { highlight: defaultPdfAnnotationStyle("highlight", "shared"), pen: defaultPdfAnnotationStyle("pen", "shared") },
  }));
  const styles = layerStyles[editingTarget];
  const [pendingCount, setPendingCount] = useState(0);
  const [failedCount, setFailedCount] = useState(0);
  const [pendingAnnotation, setPendingAnnotation] = useState<PdfAnnotation | null>(null);
  const pendingGroupRef = useRef<PendingAnnotationEntry | null>(null);
  const pendingTimerRef = useRef<number | null>(null);
  const finalizePendingRef = useRef<() => PdfAnnotationOperation | null>(() => null);
  const previousPageRef = useRef(activePageNumber);
  const scopeKey = pdfAnnotationEditorScopeKey({
    apiUrl,
    organizationId,
    pieceFileId,
    readOnly,
    userId,
  });
  const previousScopeRef = useRef(scopeKey);
  const activeRef = useRef(true);

  // A fast route change used to be able to cancel the just-enqueued POST
  // before it reached the API. Treat in-flight strokes as unsaved too, and
  // keep ordinary stroke requests alive across a document navigation.
  useUnsavedChangesWarning(
    pendingAnnotation !== null || pendingCount > 0 || failedCount > 0,
    unsavedWarning,
  );

  const replaceHistory = useCallback((
    layerType: PdfAnnotationLayerType,
    next: PdfAnnotationHistory,
  ) => {
    const updated = { ...historiesRef.current, [layerType]: next };
    historiesRef.current = updated;
    setHistories(updated);
  }, []);

  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);

  const [persistenceQueue] = useState(createPdfAnnotationPersistenceQueue);
  useEffect(() => persistenceQueue.subscribe({
    onChange: (pending, failed) => {
      if (!activeRef.current) return;
      setPendingCount(pending);
      setFailedCount(failed);
    },
    onFailure: () => {
      if (!activeRef.current) return;
      finalizePendingRef.current();
      setTool("navigate");
    },
  }), [persistenceQueue]);
  const enqueuePersistence = useCallback(
    (operation: PdfAnnotationOperation, requestApiUrl: string) => {
      persistenceQueue.enqueue(operation, requestApiUrl);
    },
    [persistenceQueue],
  );

  const clearPendingTimer = useCallback(() => {
    if (pendingTimerRef.current !== null) {
      window.clearTimeout(pendingTimerRef.current);
      pendingTimerRef.current = null;
    }
  }, []);

  const takePendingGroup = useCallback(() => {
    const entry = pendingGroupRef.current;
    if (!entry) return null;
    clearPendingTimer();
    pendingGroupRef.current = null;
    setPendingAnnotation(null);
    return entry;
  }, [clearPendingTimer]);

  const commitOperation = useCallback((
    layerType: PdfAnnotationLayerType,
    operation: PdfAnnotationOperation,
    requestApiUrl: string,
  ) => {
    replaceHistory(
      layerType,
      performPdfAnnotationOperation(historiesRef.current[layerType], operation),
    );
    enqueuePersistence(operation, requestApiUrl);
  }, [enqueuePersistence, replaceHistory]);

  const finalizePendingGroup = useCallback(() => {
    const entry = takePendingGroup();
    if (!entry) return null;
    const operation: PdfAnnotationOperation = {
      annotation: pendingAnnotationGroupToAnnotation(entry.group),
      kind: "create",
    };
    commitOperation(entry.group.layerType, operation, entry.apiUrl);
    return operation;
  }, [commitOperation, takePendingGroup]);

  useEffect(() => {
    finalizePendingRef.current = finalizePendingGroup;
  }, [finalizePendingGroup]);

  const schedulePendingFinalization = useCallback(() => {
    clearPendingTimer();
    const entry = pendingGroupRef.current;
    if (!entry) return;
    const now = Date.now();
    const idleRemaining = ANNOTATION_GROUP_IDLE_MS -
      (now - entry.group.lastInputAtMs);
    const durationRemaining = ANNOTATION_GROUP_MAX_DURATION_MS -
      (now - entry.group.startedAtMs);
    pendingTimerRef.current = window.setTimeout(
      () => finalizePendingRef.current(),
      Math.max(0, Math.min(idleRemaining, durationRemaining)),
    );
  }, [clearPendingTimer]);

  const segmentInput = useCallback((input: PdfAnnotationStrokeCompleteInput): AnnotationGroupSegmentInput => ({
    annotationType: input.annotationType,
    completedAtMs: input.completedAtMs,
    layerType: editingTarget,
    pageNumber: input.pageNumber,
    pieceFileId,
    points: simplifyPdfAnnotationPoints(input.points),
    startedAtMs: input.startedAtMs,
    style: input.style,
  }), [editingTarget, pieceFileId]);

  const beginStroke = useCallback((input: PdfAnnotationStrokeStartInput) => {
    const entry = pendingGroupRef.current;
    if (!entry) return;
    const candidate: AnnotationGroupSegmentInput = {
      annotationType: input.annotationType,
      completedAtMs: input.startedAtMs,
      layerType: editingTarget,
      pageNumber: input.pageNumber,
      pieceFileId,
      points: [input.point],
      startedAtMs: input.startedAtMs,
      style: input.style,
    };
    if (canAppendToPendingAnnotationGroup(entry.group, candidate)) {
      clearPendingTimer();
    } else {
      finalizePendingGroup();
    }
  }, [clearPendingTimer, editingTarget, finalizePendingGroup, pieceFileId]);

  const createStroke = useCallback((input: PdfAnnotationStrokeCompleteInput) => {
    if (
      !apiUrl ||
      !organizationId ||
      !userId ||
      !Number.isFinite(input.startedAtMs) ||
      !Number.isFinite(input.completedAtMs) ||
      input.completedAtMs < input.startedAtMs
    ) {
      return;
    }
    const segment = segmentInput(input);
    const candidate = {
      annotationType: segment.annotationType,
      layerType: segment.layerType,
      geometry: { segments: [{ points: segment.points }] },
      id: crypto.randomUUID(),
      pageNumber: segment.pageNumber,
      style: segment.style,
    };
    if (!isPdfAnnotationCreateInput(candidate)) return;

    const current = pendingGroupRef.current;
    const group = current && canAppendToPendingAnnotationGroup(current.group, segment)
      ? appendToPendingAnnotationGroup(current.group, segment)
      : (() => {
          finalizePendingGroup();
          return startPendingAnnotationGroup({
            createdAt: new Date().toISOString(),
            id: candidate.id,
            organizationId,
            segment,
            userId: editingTarget === "shared" ? null : userId,
          });
        })();
    const entry = { apiUrl, group };
    pendingGroupRef.current = entry;
    setPendingAnnotation(pendingAnnotationGroupToAnnotation(group));
    if (pendingAnnotationGroupReachedDurationLimit(group, input.completedAtMs)) {
      finalizePendingGroup();
    } else {
      schedulePendingFinalization();
    }
  }, [apiUrl, editingTarget, finalizePendingGroup, organizationId, schedulePendingFinalization, segmentInput, userId]);

  const cancelStroke = useCallback(() => {
    const entry = pendingGroupRef.current;
    if (!entry) return;
    if (
      Date.now() - entry.group.lastInputAtMs >= ANNOTATION_GROUP_IDLE_MS ||
      pendingAnnotationGroupReachedDurationLimit(entry.group, Date.now())
    ) {
      finalizePendingGroup();
    } else {
      schedulePendingFinalization();
    }
  }, [finalizePendingGroup, schedulePendingFinalization]);

  const perform = useCallback(
    (operation: PdfAnnotationOperation) => {
      if (!apiUrl || !online || readOnly || !visibility[editingTarget] || (editingTarget === "shared" && !canEditShared) || loadStatus !== "ready" || persistenceQueue.hasFailed()) {
        return;
      }
      commitOperation(editingTarget, operation, apiUrl);
    },
    [apiUrl, canEditShared, commitOperation, editingTarget, loadStatus, online, persistenceQueue, readOnly, visibility],
  );

  const deleteAnnotation = useCallback(
    (annotationId: string) => {
      finalizePendingGroup();
      const annotation = historiesRef.current[editingTarget].annotations.find(
        (candidate) => candidate.id === annotationId,
      );
      if (annotation) perform({ annotation, kind: "delete" });
    },
    [editingTarget, finalizePendingGroup, perform],
  );

  const undo = useCallback(() => {
    if (!online || readOnly || !visibility[editingTarget] || (editingTarget === "shared" && !canEditShared) || loadStatus !== "ready" || persistenceQueue.hasFailed()) return;
    const pending = pendingGroupRef.current;
    if (pending?.group.layerType === editingTarget) {
      const entry = takePendingGroup();
      if (!entry) return;
      const recorded = performPdfAnnotationOperation(
        historiesRef.current[editingTarget],
        { annotation: pendingAnnotationGroupToAnnotation(entry.group), kind: "create" },
      );
      replaceHistory(editingTarget, undoPdfAnnotationOperation(recorded).history);
      return;
    }
    const result = undoPdfAnnotationOperation(historiesRef.current[editingTarget]);
    if (!result.persistence) return;
    replaceHistory(editingTarget, result.history);
    if (apiUrl) enqueuePersistence(result.persistence, apiUrl);
  }, [apiUrl, canEditShared, editingTarget, enqueuePersistence, loadStatus, online, persistenceQueue, readOnly, replaceHistory, takePendingGroup, visibility]);

  const redo = useCallback(() => {
    if (!online || readOnly || !visibility[editingTarget] || (editingTarget === "shared" && !canEditShared) || loadStatus !== "ready" || persistenceQueue.hasFailed()) return;
    finalizePendingGroup();
    const result = redoPdfAnnotationOperation(historiesRef.current[editingTarget]);
    if (!result.persistence) return;
    replaceHistory(editingTarget, result.history);
    if (apiUrl) enqueuePersistence(result.persistence, apiUrl);
  }, [apiUrl, canEditShared, editingTarget, enqueuePersistence, finalizePendingGroup, loadStatus, online, persistenceQueue, readOnly, replaceHistory, visibility]);

  const retry = useCallback(() => {
    persistenceQueue.retry();
  }, [persistenceQueue]);

  const setStyle = useCallback(
    (annotationType: PdfAnnotationType, style: PdfAnnotationStyle) => {
      const current = layerStyles[editingTarget][annotationType];
      if (
        current.color === style.color &&
        current.opacity === style.opacity &&
        current.width === style.width
      ) {
        return;
      }
      finalizePendingGroup();
      setLayerStyles((current) => ({ ...current, [editingTarget]: { ...current[editingTarget], [annotationType]: style } }));
    },
    [editingTarget, finalizePendingGroup, layerStyles],
  );

  const changeTool = useCallback((nextTool: PdfAnnotationTool) => {
    const editingAvailableNow = loadStatus === "ready" &&
      !persistenceQueue.hasFailed() && online && !readOnly &&
      visibility[editingTarget] &&
      (editingTarget === "personal" || canEditShared);
    if (nextTool !== "navigate" && !editingAvailableNow) return;
    if (nextTool !== tool) finalizePendingGroup();
    setTool(nextTool);
  }, [canEditShared, editingTarget, finalizePendingGroup, loadStatus, online, persistenceQueue, readOnly, tool, visibility]);

  const changeVisibility = useCallback((
    update: SetStateAction<{ personal: boolean; shared: boolean }>,
  ) => {
    const next = typeof update === "function" ? update(visibility) : update;
    if (visibility[editingTarget] && !next[editingTarget]) finalizePendingGroup();
    setVisibility(next);
  }, [editingTarget, finalizePendingGroup, visibility]);

  const changeEditingTarget = useCallback((target: PdfAnnotationLayerType) => {
    if (target === editingTarget) return;
    if (target === "shared" && (!canEditShared || !online || readOnly)) return;
    finalizePendingGroup();
    setTool("navigate");
    setEditingTarget(target);
    setVisibility((current) => ({ ...current, [target]: true }));
    if (target === "shared") {
      const key = `pdf-shared-notice:${organizationId}:${userId}`;
      try {
        if (!sessionStorage.getItem(key)) {
          setSharedNotice(true);
          sessionStorage.setItem(key, "shown");
        }
      } catch { setSharedNotice(true); }
    } else {
      setSharedNotice(false);
    }
  }, [canEditShared, editingTarget, finalizePendingGroup, online, organizationId, readOnly, userId]);

  useEffect(() => {
    activeRef.current = true;
    return () => {
      finalizePendingRef.current();
      clearPendingTimer();
      activeRef.current = false;
    };
  }, [clearPendingTimer]);

  useEffect(() => {
    if (!online || readOnly || loadStatus !== "ready") finalizePendingGroup();
  }, [finalizePendingGroup, loadStatus, online, readOnly]);

  useEffect(() => {
    if (previousPageRef.current !== activePageNumber) {
      finalizePendingGroup();
      previousPageRef.current = activePageNumber;
    }
  }, [activePageNumber, finalizePendingGroup]);

  useEffect(() => {
    if (previousScopeRef.current !== scopeKey) {
      finalizePendingGroup();
      const next = layerHistories(initialAnnotations);
      historiesRef.current = next;
      setHistories(next);
      setCanEditShared(initialCanEditShared);
      setLoadStatus(readOnly || !apiUrl ? "read_only" : "ready");
      setTool("navigate");
      previousScopeRef.current = scopeKey;
    }
  }, [
    apiUrl,
    finalizePendingGroup,
    initialAnnotations,
    initialCanEditShared,
    readOnly,
    scopeKey,
  ]);

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") finalizePendingRef.current();
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => document.removeEventListener("visibilitychange", handleVisibilityChange);
  }, []);

  const editingAvailable = loadStatus === "ready" && failedCount === 0 && online && !readOnly && visibility[editingTarget] && (editingTarget === "personal" || canEditShared);

  return {
    annotations: [
      ...(visibility.shared ? histories.shared.annotations : []),
      ...(visibility.personal ? histories.personal.annotations : []),
      ...(pendingAnnotation && visibility[annotationLayerType(pendingAnnotation)]
        ? [pendingAnnotation]
        : []),
    ],
    beginStroke,
    cancelStroke,
    editingTarget,
    visibility,
    setVisibility: changeVisibility,
    canEditShared,
    sharedEditingAvailable: canEditShared && online && !readOnly,
    sharedNotice,
    hasShared: histories.shared.annotations.length > 0 || pendingAnnotation?.layerType === "shared",
    setEditingTarget: changeEditingTarget,
    canRedo: editingAvailable && pendingAnnotation === null && history.redoStack.length > 0,
    canUndo: editingAvailable && (
      history.undoStack.length > 0 ||
      (pendingAnnotation !== null && annotationLayerType(pendingAnnotation) === editingTarget)
    ),
    createStroke,
    deleteAnnotation,
    editingAvailable,
    failedCount,
    loadStatus: !online || readOnly ? "read_only" as const : loadStatus,
    pendingCount,
    redo,
    retry,
    setStyle,
    setTool: changeTool,
    styles,
    tool: editingAvailable ? tool : "navigate",
    undo,
  };
}

function layerHistories(annotations: readonly PdfAnnotation[]) {
  const normalized = annotations.map((annotation) => ({
    ...annotation,
    geometry: normalizePdfAnnotationGeometry(annotation.geometry),
  }));
  return {
    personal: initialPdfAnnotationHistory(normalized.filter((item) => annotationLayerType(item) === "personal")),
    shared: initialPdfAnnotationHistory(normalized.filter((item) => annotationLayerType(item) === "shared")),
  };
}

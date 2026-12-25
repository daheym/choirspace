import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { build } from "esbuild";

const model = await importBundled("lib/pdf-annotations/model.ts");
const grouping = await importBundled("lib/pdf-annotations/grouping.ts");
const history = await importBundled("lib/pdf-annotations/history.ts");
const editorScope = await importBundled("lib/pdf-annotations/editor-scope.ts");
const packageManifest = await importBundled("lib/offline/package-manifest.ts");
const server = await importBundled("lib/pdf-annotations/server.ts");

const organizationId = "00000000-0000-0000-0000-000000000001";
const userId = "20000000-0000-4000-8000-000000000001";
const otherUserId = "20000000-0000-4000-8000-000000000002";
const membershipId = "30000000-0000-4000-8000-000000000001";
const ensembleId = "40000000-0000-4000-8000-000000000001";
const pieceId = "50000000-0000-4000-8000-000000000001";
const fileA = "60000000-0000-4000-8000-000000000001";
const fileB = "60000000-0000-4000-8000-000000000002";
const otherOrganizationId = "10000000-0000-4000-8000-000000000002";

const scopeA = {
  apiUrl: `/api/o/${organizationId}/pieces/${pieceId}/pdf-annotations/${fileA}`,
  organizationId,
  pieceFileId: fileA,
  readOnly: false,
  userId,
};
assert.equal(
  editorScope.pdfAnnotationEditorScopeKey(scopeA),
  editorScope.pdfAnnotationEditorScopeKey({ ...scopeA }),
  "equivalent rerenders retain the same annotation scope",
);
assert.notEqual(
  editorScope.pdfAnnotationEditorScopeKey(scopeA),
  editorScope.pdfAnnotationEditorScopeKey({ ...scopeA, pieceFileId: fileB }),
  "a new PDF target creates a new annotation scope",
);
assert.notEqual(
  editorScope.pdfAnnotationEditorScopeKey(scopeA),
  editorScope.pdfAnnotationEditorScopeKey({ ...scopeA, userId: otherUserId }),
  "personal annotation state is partitioned by user",
);
assert.notEqual(
  editorScope.pdfAnnotationEditorScopeKey(scopeA),
  editorScope.pdfAnnotationEditorScopeKey({
    ...scopeA,
    organizationId: otherOrganizationId,
  }),
  "annotation editor state is partitioned by organization",
);

const point = model.normalizedPointFromClient(350, 475, {
  height: 750,
  left: 100,
  top: 100,
  width: 500,
});
assert.deepEqual(point, { x: 0.5, y: 0.5 });
assert.deepEqual(
  model.renderedPointFromNormalized(point, 500, 750),
  { x: 250, y: 375 },
);
assert.deepEqual(
  model.renderedPointFromNormalized(point, 920, 1380),
  { x: 460, y: 690 },
);
assert.deepEqual(point, { x: 0.5, y: 0.5 }, "resize must not mutate canonical geometry");
assert.deepEqual(
  model.normalizedPointFromClient(-100, 9999, {
    height: 100,
    left: 0,
    top: 0,
    width: 100,
  }),
  { x: 0, y: 1 },
);

const rawPoints = Array.from({ length: 12_000 }, (_, index) => ({
  x: Math.min(1, index / 11_999),
  y: 0.5 + Math.sin(index / 80) * 0.05,
}));
const simplified = model.simplifyPdfAnnotationPoints(rawPoints);
assert.ok(simplified.length <= model.PDF_ANNOTATION_MAX_POINTS);
assert.deepEqual(simplified[0], rawPoints[0]);
assert.deepEqual(simplified.at(-1), rawPoints.at(-1));
assert.match(model.pdfAnnotationPath(simplified), /^M /u);

const pen = annotation({
  id: "70000000-0000-4000-8000-000000000001",
  type: "pen",
});
const legacyOrganizationId = "00000000-0000-0000-0000-000000000001";
const legacyAnnotation = { ...pen, organizationId: legacyOrganizationId };
const legacyGeometry = {
  points: model.pdfAnnotationSegments(pen.geometry)[0].points,
};
assert.deepEqual(
  model.parsePdfAnnotation({
    ...model.serializePdfAnnotation(legacyAnnotation),
    geometry: legacyGeometry,
  }),
  legacyAnnotation,
  "legacy single-path annotations must normalize without losing geometry",
);
assert.equal(
  model.isPdfAnnotation(legacyAnnotation),
  true,
  "API and offline annotation validators must accept the original organization ID",
);
for (const key of ["id", "organizationId", "pieceFileId", "userId"]) {
  assert.equal(model.isPdfAnnotation({ ...pen, [key]: "not-a-uuid" }), false);
  assert.equal(model.isPdfAnnotation({ ...pen, [key]: " AAAAAAAA-0000-4000-8000-000000000001 " }), false);
}
const jsonbAnnotation = model.parsePdfAnnotation({
  ...model.serializePdfAnnotation(pen),
  geometry: {
    segments: model.pdfAnnotationSegments(pen.geometry).map((segment) => ({
      points: segment.points.map(({ x, y }) => ({ y, x })),
    })),
  },
  style: { color: pen.style.color, width: pen.style.width, opacity: pen.style.opacity },
});
assert.ok(jsonbAnnotation);
assert.equal(
  model.samePdfAnnotationContent(pen, jsonbAnnotation),
  true,
  "retries must compare JSON content independently of PostgreSQL jsonb key ordering",
);
assert.equal(model.samePdfAnnotationContent(pen, {
  ...jsonbAnnotation, style: { ...jsonbAnnotation.style, width: 0.006 },
}), false, "a reused ID with a different stroke style remains a conflict");
assert.equal(model.samePdfAnnotationContent(pen, {
  ...jsonbAnnotation,
  geometry: {
    segments: model.pdfAnnotationSegments(jsonbAnnotation.geometry).map((segment) => ({
      points: [...segment.points].reverse(),
    })),
  },
}), false, "stroke point order remains significant");

const multiSegmentPen = {
  ...pen,
  geometry: {
    segments: [
      { points: [{ x: 0.2, y: 0.3 }, { x: 0.4, y: 0.3 }] },
      { points: [{ x: 0.3, y: 0.2 }, { x: 0.3, y: 0.4 }] },
    ],
  },
};
assert.deepEqual(
  model.parsePdfAnnotation(model.serializePdfAnnotation(multiSegmentPen)),
  multiSegmentPen,
  "new multi-segment annotations must round-trip without geometry loss",
);
assert.equal(model.isPdfAnnotation(multiSegmentPen), true);
assert.equal(model.pdfAnnotationSegments(multiSegmentPen.geometry).length, 2);

// Exercise the real read and duplicate-create paths with PostgreSQL's returned
// JSON shape. The prior SQL harness covered grants but never parsed a stored row.
const savedLegacyRow = {
  ...model.serializePdfAnnotation(legacyAnnotation),
  geometry: legacyGeometry,
  style: { color: pen.style.color, width: pen.style.width, opacity: pen.style.opacity },
};
const queryFilters = [];
const databaseQuery = {
  select() { return this; },
  eq(column, value) { queryFilters.push([column, value]); return this; },
  in(column, value) { queryFilters.push([column, value]); return this; },
  order() { return this; },
  then(resolve) { return Promise.resolve({ data: [savedLegacyRow], error: null }).then(resolve); },
  async maybeSingle() { return { data: savedLegacyRow, error: null }; },
  async insert() { return { error: { code: "23505" } }; },
};
const savedAnnotationContext = {
  ensembleId,
  memberVoiceGroupId: null,
  organizationId: legacyOrganizationId,
  supabase: { from(table) { if (table === "pdf_annotation_layers") return { select() { return this; }, eq() { return this; }, async maybeSingle() { return { data: { id: pen.layerId }, error: null }; } }; assert.equal(table, "pdf_annotations"); return databaseQuery; } },
  choirContext: { organizationId: legacyOrganizationId, role: "member", userId },
};
assert.deepEqual(
  await server.loadVisiblePdfAnnotations(savedAnnotationContext, [fileA]),
  [legacyAnnotation],
  "the API loader must return already-saved legacy organization strokes",
);
assert.ok(queryFilters.every(([column]) => column !== "organization_id"));
// Owner privacy and shared access are enforced through layer RLS; see SQL harness.
assert.ok(queryFilters.some(([column, value]) => column === "piece_file_id" && value[0] === fileA));
assert.deepEqual(
  await server.createPdfAnnotation(
    savedAnnotationContext,
    { id: fileA, kind: "piece_file" },
    pen,
  ),
  legacyAnnotation,
  "a retried POST for a saved stroke must return success after a lost response",
);
await assert.rejects(
  server.createPdfAnnotation(
    savedAnnotationContext,
    { id: fileA, kind: "piece_file" },
    { ...pen, style: { ...pen.style, width: 0.006 } },
  ),
  (error) => error.status === 409,
  "a genuinely different stroke cannot overwrite an existing ID",
);
const highlight = annotation({
  id: "70000000-0000-4000-8000-000000000002",
  type: "highlight",
});
let editor = history.initialPdfAnnotationHistory([]);
editor = history.performPdfAnnotationOperation(editor, {
  annotation: pen,
  kind: "create",
});
assert.equal(editor.annotations.length, 1, "pen creates one stroke object");
editor = history.performPdfAnnotationOperation(editor, {
  annotation: highlight,
  kind: "create",
});
assert.equal(editor.annotations.length, 2, "highlight creates one stroke object");
editor = history.performPdfAnnotationOperation(editor, {
  annotation: pen,
  kind: "delete",
});
assert.deepEqual(editor.annotations.map((item) => item.id), [highlight.id]);

let result = history.undoPdfAnnotationOperation(editor);
editor = result.history;
assert.equal(editor.annotations.length, 2, "undo restores a deleted whole stroke");
result = history.undoPdfAnnotationOperation(editor);
editor = result.history;
assert.deepEqual(editor.annotations.map((item) => item.id), [pen.id]);
result = history.redoPdfAnnotationOperation(editor);
editor = result.history;
assert.equal(editor.annotations.length, 2, "redo reapplies create");

assert.equal(
  model.isPdfAnnotationCreateInput({
    annotationType: "pen",
    geometry: pen.geometry,
    id: pen.id,
    pageNumber: 1,
    style: pen.style,
  }),
  true,
);
assert.equal(
  model.isPdfAnnotationCreateInput({
    annotationType: "text",
    geometry: pen.geometry,
    id: pen.id,
    pageNumber: 1,
    style: pen.style,
  }),
  false,
);
assert.equal(
  model.isPdfAnnotationCreateInput({
    annotationType: "pen",
    geometry: { points: [{ x: 1.01, y: 0.5 }] },
    id: pen.id,
    pageNumber: 1,
    style: pen.style,
  }),
  false,
);
assert.equal(
  model.isPdfAnnotationCreateInput({
    annotationType: "pen",
    geometry: { points: Array.from({ length: 4097 }, () => ({ x: 0.5, y: 0.5 })) },
    id: pen.id,
    pageNumber: 1,
    style: pen.style,
  }),
  false,
);
assert.equal(
  model.isPdfAnnotationCreateInput({
    annotationType: "pen",
    geometry: pen.geometry,
    id: pen.id,
    pageNumber: 1,
    style: { ...pen.style, color: "url(javascript:alert(1))" },
  }),
  false,
);

const baseSegment = (overrides = {}) => ({
  annotationType: "pen",
  completedAtMs: 1_050,
  layerType: "personal",
  pageNumber: 1,
  pieceFileId: fileA,
  points: [{ x: 0.2, y: 0.2 }],
  startedAtMs: 1_000,
  style: model.defaultPdfAnnotationStyle("pen"),
  ...overrides,
});
const baseGroup = grouping.startPendingAnnotationGroup({
  createdAt: "2026-09-20T00:00:00.000Z",
  id: "75000000-0000-4000-8000-000000000001",
  organizationId,
  segment: baseSegment(),
  userId,
});
const nearbySecond = baseSegment({
  completedAtMs: 1_250,
  points: [{ x: 0.22, y: 0.21 }],
  startedAtMs: 1_200,
});
assert.equal(grouping.canAppendToPendingAnnotationGroup(baseGroup, nearbySecond), true);
const groupedPlus = grouping.appendToPendingAnnotationGroup(baseGroup, nearbySecond);
assert.equal(groupedPlus.segments.length, 2, "nearby strokes inside the idle window group");
assert.equal(model.pdfAnnotationSegments(
  grouping.pendingAnnotationGroupToAnnotation(groupedPlus).geometry,
).length, 2);
assert.equal(grouping.canAppendToPendingAnnotationGroup(baseGroup, baseSegment({
  completedAtMs: 1_700,
  startedAtMs: 1_650,
})), false, "the idle threshold is exclusive");
assert.equal(grouping.canAppendToPendingAnnotationGroup(baseGroup, baseSegment({
  completedAtMs: 1_250,
  startedAtMs: 1_200,
  style: { ...model.defaultPdfAnnotationStyle("pen"), width: 0.006 },
})), false, "width changes split groups");
assert.equal(grouping.canAppendToPendingAnnotationGroup(baseGroup, baseSegment({
  completedAtMs: 1_250,
  startedAtMs: 1_200,
  style: { ...model.defaultPdfAnnotationStyle("pen"), color: "#dc2626" },
})), false, "color changes split groups");
assert.equal(grouping.canAppendToPendingAnnotationGroup(baseGroup, baseSegment({
  annotationType: "highlight",
  completedAtMs: 1_250,
  startedAtMs: 1_200,
  style: model.defaultPdfAnnotationStyle("highlight"),
})), false, "tool changes split groups");
const highlightSegment = baseSegment({
  annotationType: "highlight",
  style: model.defaultPdfAnnotationStyle("highlight"),
});
const highlightGroup = grouping.startPendingAnnotationGroup({
  createdAt: "2026-09-20T00:00:00.000Z",
  id: "75000000-0000-4000-8000-000000000002",
  organizationId,
  segment: highlightSegment,
  userId,
});
assert.equal(grouping.canAppendToPendingAnnotationGroup(highlightGroup, baseSegment({
  annotationType: "highlight",
  completedAtMs: 1_250,
  points: [{ x: 0.215, y: 0.2 }],
  startedAtMs: 1_200,
  style: model.defaultPdfAnnotationStyle("highlight"),
})), true, "nearby highlight segments group inside the tighter distance threshold");
assert.equal(grouping.canAppendToPendingAnnotationGroup(highlightGroup, baseSegment({
  annotationType: "highlight",
  completedAtMs: 1_250,
  points: [{ x: 0.225, y: 0.2 }],
  startedAtMs: 1_200,
  style: model.defaultPdfAnnotationStyle("highlight"),
})), false, "highlight grouping stays more conservative than pen grouping");
assert.equal(grouping.canAppendToPendingAnnotationGroup(baseGroup, baseSegment({
  completedAtMs: 1_250,
  layerType: "shared",
  startedAtMs: 1_200,
})), false, "layer changes split groups");
assert.equal(grouping.canAppendToPendingAnnotationGroup(baseGroup, baseSegment({
  completedAtMs: 1_250,
  pageNumber: 2,
  startedAtMs: 1_200,
})), false, "page changes split groups");
assert.equal(grouping.canAppendToPendingAnnotationGroup(baseGroup, baseSegment({
  completedAtMs: 1_250,
  pieceFileId: fileB,
  startedAtMs: 1_200,
})), false, "file revision changes split groups");
assert.equal(grouping.canAppendToPendingAnnotationGroup(baseGroup, baseSegment({
  completedAtMs: 1_250,
  points: [{ x: 0.8, y: 0.8 }],
  startedAtMs: 1_200,
})), false, "rapid distant marks remain separate");

let dotGroup = baseGroup;
for (let index = 1; index < 3; index += 1) {
  const dot = baseSegment({
    completedAtMs: 1_050 + index * 100,
    points: [{ x: 0.2 + index * 0.015, y: 0.2 }],
    startedAtMs: 1_000 + index * 100,
  });
  assert.equal(grouping.canAppendToPendingAnnotationGroup(dotGroup, dot), true);
  dotGroup = grouping.appendToPendingAnnotationGroup(dotGroup, dot);
}
assert.equal(dotGroup.segments.length, 3, "nearby taps remain valid grouped dots");

let cappedGroup = baseGroup;
for (let index = 1; index < model.PDF_ANNOTATION_MAX_SEGMENTS; index += 1) {
  const next = baseSegment({
    completedAtMs: 1_045 + index * 15,
    startedAtMs: 1_040 + index * 15,
  });
  assert.equal(grouping.canAppendToPendingAnnotationGroup(cappedGroup, next), true);
  cappedGroup = grouping.appendToPendingAnnotationGroup(cappedGroup, next);
}
assert.equal(cappedGroup.segments.length, model.PDF_ANNOTATION_MAX_SEGMENTS);
assert.equal(grouping.canAppendToPendingAnnotationGroup(cappedGroup, baseSegment({
  completedAtMs: 1_300,
  startedAtMs: 1_290,
})), false, "the segment cap forces a new logical annotation");
assert.equal(grouping.pendingAnnotationGroupReachedDurationLimit(baseGroup, 6_000), true);

assert.equal(model.isPdfAnnotationCreateInput({
  annotationType: "pen",
  geometry: {
    segments: Array.from({ length: model.PDF_ANNOTATION_MAX_SEGMENTS + 1 }, () => ({
      points: [{ x: 0.5, y: 0.5 }],
    })),
  },
  id: pen.id,
  pageNumber: 1,
  style: pen.style,
}), false, "server input validation rejects too many segments");
assert.equal(model.isPdfAnnotationCreateInput({
  annotationType: "pen",
  geometry: {
    segments: [
      { points: Array.from({ length: 2_100 }, () => ({ x: 0.5, y: 0.5 })) },
      { points: Array.from({ length: 2_100 }, () => ({ x: 0.5, y: 0.5 })) },
    ],
  },
  id: pen.id,
  pageNumber: 1,
  style: pen.style,
}), false, "server input validation caps total points across segments");

const benchmarkGroups = [];
for (let index = 0; index < 20; index += 1) {
  const cluster = Math.floor(index / 5);
  const segment = baseSegment({
    completedAtMs: 1_050 + index * 100,
    points: [{ x: 0.1 + cluster * 0.2 + (index % 5) * 0.005, y: 0.2 }],
    startedAtMs: 1_000 + index * 100,
  });
  const current = benchmarkGroups.at(-1);
  if (current && grouping.canAppendToPendingAnnotationGroup(current, segment)) {
    benchmarkGroups[benchmarkGroups.length - 1] = grouping.appendToPendingAnnotationGroup(current, segment);
  } else {
    benchmarkGroups.push(grouping.startPendingAnnotationGroup({
      createdAt: "2026-09-20T00:00:00.000Z",
      id: `76000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
      organizationId,
      segment,
      userId,
    }));
  }
}
assert.equal(benchmarkGroups.length, 4, "20 rapid strokes in four spatial clusters become four objects");

const manifest = offlineManifest([pen]);
assert.equal(packageManifest.isOfflinePiecePackageManifest(manifest, {
  ensembleId,
  membershipId,
  organizationId,
  pieceId,
  userId,
}), true);
assert.equal(packageManifest.isOfflinePiecePackageManifest({
  ...manifest,
  annotations: [legacyAnnotation],
  assets: manifest.assets.map((asset) => ({
    ...asset,
    downloadUrl: asset.downloadUrl.replace(organizationId, legacyOrganizationId),
    organizationId: legacyOrganizationId,
  })),
  organizationId: legacyOrganizationId,
}, {
  ensembleId, membershipId, organizationId: legacyOrganizationId, pieceId, userId,
}), true, "existing offline package validation must also preserve legacy organization strokes");
assert.equal(
  packageManifest.isOfflinePiecePackageManifest(
    offlineManifest([{ ...pen, userId: otherUserId }]),
    { ensembleId, membershipId, organizationId, pieceId, userId },
  ),
  false,
  "offline annotations remain user-partitioned",
);
assert.equal(
  packageManifest.isOfflinePiecePackageManifest(
    offlineManifest([{ ...pen, pieceFileId: fileB }]),
    { ensembleId, membershipId, organizationId, pieceId, userId },
  ),
  false,
  "annotations from revision A cannot bind to an absent revision B asset",
);

const sharedSnapshotStroke = { ...pen, userId: null, layerType: "shared", style: model.defaultPdfAnnotationStyle("pen", "shared") };
assert.equal(packageManifest.isOfflinePiecePackageManifest(offlineManifest([pen, sharedSnapshotStroke])), false, "duplicate IDs across layers are rejected");
const distinctShared = { ...sharedSnapshotStroke, id: "74000000-0000-4000-8000-000000000001" };
assert.equal(packageManifest.isOfflinePiecePackageManifest(offlineManifest([pen, distinctShared])), true, "own plus shared annotations can sync without PDF-byte changes");
assert.equal(packageManifest.isOfflinePiecePackageManifest(offlineManifest([{ ...distinctShared, userId: otherUserId }])), false, "a foreign personal owner cannot masquerade as shared");
assert.equal(packageManifest.isOfflinePiecePackageManifest(offlineManifest([{ ...distinctShared, layerId: undefined }])), false, "shared snapshots require a canonical layer ID");
assert.equal(packageManifest.isOfflinePiecePackageManifest(offlineManifest([{ ...distinctShared, pieceFileId: fileB }])), false, "shared snapshots retain exact revision binding");

const overlaySource = await read("components/pdf/PdfAnnotationOverlay.tsx");
const editorSource = await read("components/pdf/usePdfAnnotationEditor.ts");
const pageSource = await read("components/pdf/PdfPage.tsx");
const documentViewerSource = await read("components/pdf/PdfDocumentViewer.tsx");
const concertModeSource = await read("components/concerts/ConcertModeShell.tsx");
const pdfToolbarSource = await read("components/pdf/PdfToolbar.tsx");
const toolbarSource = await read("components/pdf/PdfAnnotationToolbar.tsx");
const routeSource = await read(
  "app/api/o/[organizationId]/e/[ensembleId]/pieces/[pieceId]/pdf-annotations/[fileId]/route.ts",
);
const learningRouteSource = await read(
  "app/api/o/[organizationId]/learning/[resourceId]/pdf-annotations/route.ts",
);
const learningReadPageSource = await read(
  "components/learning/LearningResourceReadPage.tsx",
);
const serverSource = await read("lib/pdf-annotations/server.ts");
const persistenceSource = await read("lib/pdf-annotations/persistence.ts");
import { baseline, functionSql, tableSql, policySql } from "./lib/schema-contract.mjs";
const offlineViewerSource = await read("components/offline/OfflineSavedPiece.tsx");

assert.match(pageSource, /relative[\s\S]*PdfAnnotationOverlay/u);
assert.match(overlaySource, /onPointerCancel=\{cancelStroke\}/u);
assert.match(overlaySource, /setPointerCapture/u);
assert.match(overlaySource, /touchAction:[\s\S]*"none"/u);
assert.match(overlaySource, /stroke="transparent"[\s\S]*strokeWidth/u);
assert.doesNotMatch(overlaySource, /dangerouslySetInnerHTML/u);
assert.match(editorSource, /onStrokeComplete|createStroke/u);
assert.match(editorSource, /failedMutationsRef|retry|useUnsavedChangesWarning/u);
assert.match(
  editorSource,
  /useState\(\(\) => layerHistories\(initialAnnotations\)\)/u,
  "the server snapshot initializes editor history, including an empty snapshot",
);
assert.match(
  editorSource,
  /readOnly \|\| !apiUrl \? "read_only" : "ready"/u,
  "an editable server snapshot is ready without a client read",
);
assert.match(
  editorSource,
  /useState\(\(\) => navigator\.onLine\)/u,
  "cold offline mounts are read-only without relying on a failed annotation GET",
);
assert.doesNotMatch(
  editorSource,
  /void fetch\(apiUrl/u,
  "normal mount must not issue a client annotation GET",
);
assert.match(editorSource, /previousScopeRef\.current !== scopeKey/u);
assert.match(editorSource, /setHistories\(next\)/u);
assert.match(
  editorSource,
  /pendingAnnotation !== null \|\| pendingCount > 0 \|\| failedCount > 0/u,
);
assert.match(editorSource, /window\.setTimeout\([\s\S]*ANNOTATION_GROUP_IDLE_MS/u);
assert.match(editorSource, /finalizePendingGroup/u);
assert.match(editorSource, /visibilitychange/u);
assert.match(overlaySource, /const segments = pdfAnnotationSegments\(annotation\.geometry\)/u);
assert.match(overlaySource, /segments\.map/u);
assert.match(persistenceSource, /keepalive:[^\n]*60_000/u);
assert.match(persistenceSource, /"POST" : "DELETE"/u);
assert.match(toolbarSource, /icon=\{<PenIcon \/>\}/u);
assert.match(toolbarSource, /icon=\{<HighlightIcon \/>\}/u);
assert.match(toolbarSource, /icon=\{<HandIcon \/>\}/u);
assert.match(toolbarSource, /icon=\{<UndoIcon \/>\}/u);
assert.match(toolbarSource, /icon=\{<RedoIcon \/>\}/u);
assert.match(toolbarSource, /aria-label=\{label\}/u);
assert.match(toolbarSource, /backgroundColor: style\.color/u);
assert.match(toolbarSource, /height: previewHeight/u);
assert.match(toolbarSource, /className="absolute inset-0 size-full cursor-pointer opacity-0"/u);
assert.doesNotMatch(toolbarSource, /pendingCount > 0|labels\.saving/u);
assert.match(pdfToolbarSource, /children\?: ReactNode/u);
assert.match(pdfToolbarSource, /grid-cols-\[minmax\(0,1fr\)_auto\]/u);
assert.match(pdfToolbarSource, /min-\[720px\]:grid-cols-\[auto_minmax\(0,1fr\)_auto\]/u);
assert.match(pdfToolbarSource, /<ExternalLinkIcon \/>/u);
assert.match(pdfToolbarSource, /<span className="sr-only">\{labels\.openExternally\}<\/span>/u);
assert.match(documentViewerSource, /<PdfToolbar[\s\S]*variant="embedded"[\s\S]*<\/PdfToolbar>/u);
assert.match(concertModeSource, /readOnly=\{offlineExit\}/u);
assert.match(concertModeSource, /readOnly: readOnly \|\| !navigator\.onLine/u);
assert.doesNotMatch(
  overlaySource.slice(
    overlaySource.indexOf("const handlePointerMove"),
    overlaySource.indexOf("const finishStroke"),
  ),
  /fetch|onStrokeComplete/u,
  "pointer movement must remain in-memory",
);
assert.match(routeSource, /maximumRequestCharacters = 300_000/u);
assert.doesNotMatch(routeSource, /service_role|createPrivilegedDatabaseClient/u);
assert.match(learningRouteSource, /loadAuthorizedLearningResourcePdf/u);
assert.match(learningRouteSource, /kind: "learning_resource"/u);
assert.match(learningRouteSource, /maximumRequestCharacters = 300_000/u);
assert.doesNotMatch(learningRouteSource, /service_role|createPrivilegedDatabaseClient/u);
assert.match(learningReadPageSource, /annotationContext=\{\{/u);
assert.match(learningReadPageSource, /\/learning\/\$\{resource\.id\}\/pdf-annotations/u);
assert.match(
  learningReadPageSource,
  /loadVisiblePdfAnnotationsForTarget/u,
  "Learning Resource PDFs receive their authorized server snapshot before hydration",
);
assert.match(learningReadPageSource, /annotations: initialPdfAnnotations/u);
assert.match(serverSource, /\.insert\(serialized\);/u);
assert.match(serverSource, /learning_resource_id/u);
assert.doesNotMatch(
  serverSource,
  /\.insert\(serialized\)[\s\S]{0,120}\.select\(/u,
  "annotation persistence must not depend on a returned-row SELECT policy",
);
assert.match(baseline, /ALTER TABLE public\.pdf_annotations ENABLE ROW LEVEL SECURITY/u);
assert.match(policySql("Read authorized layered PDF annotations", "public.pdf_annotations"), /private\.can_read_pdf_annotation_layer/u);
assert.match(functionSql("private.can_read_pdf_annotation_file"), /f\.file_type = 'pdf'[\s\S]+private\.can_read_piece_file/u);
assert.match(baseline, /GRANT SELECT,INSERT,DELETE ON TABLE public\.pdf_annotations TO authenticated;/u);
assert.doesNotMatch(baseline, /GRANT .*UPDATE.* ON TABLE public\.pdf_annotations TO authenticated;/iu);
const geometry = functionSql("private.is_valid_pdf_annotation_geometry");
assert.doesNotMatch(geometry, /<svg|dangerouslySetInnerHTML/iu);
assert.match(geometry, /segment_count < 1 or segment_count > 16/u);
assert.match(geometry, /total_point_count > 4096/u);
assert.match(tableSql("public.pdf_annotations"), /private\.is_valid_pdf_annotation_geometry\(geometry\)/u);
assert.match(offlineViewerSource, /manifest\.annotations \?\? \[\]/u);
assert.match(offlineViewerSource, /readOnly: true/u);

const manyAnnotations = Array.from({ length: 200 }, (_, index) => annotation({
  id: `71000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
  pageNumber: Math.floor(index / 50) + 1,
  type: index % 2 === 0 ? "pen" : "highlight",
}));
assert.equal(
  manyAnnotations.filter((item) => item.pageNumber === 1).length,
  50,
);
assert.ok(manyAnnotations.every((item) =>
  model.pdfAnnotationSegments(item.geometry).every((segment) =>
    model.pdfAnnotationPath(segment.points).length > 0,
  ),
));

if (process.argv.includes("--full")) {
  const harness = await read("supabase/tests/personal_pdf_annotations_harness.sql");
  const result = spawnSync(
    "docker",
    ["exec", "-i", process.env.PDF_ANNOTATIONS_DB_CONTAINER ?? process.env.SUPABASE_DB_CONTAINER ?? "supabase_db_choirspace-local", "psql", "--set", "ON_ERROR_STOP=1", "--username", "postgres", "--dbname", "postgres"],
    { encoding: "utf8", input: harness },
  );
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stderr || result.stdout);
  for (const marker of [
    "owner_exact_create_and_read",
    "cross_user_read_delete_denied",
    "admin_not_annotation_supervisor",
    "foreign_file_and_payload_validation",
    "exact_pdf_revision_binding",
    "guest_denied",
    "owner_whole_stroke_delete",
    "residue_rollback",
  ]) {
    assert.match(
      result.stdout,
      new RegExp(`PDF_ANNOTATIONS\\|PASS\\|${marker}`, "u"),
    );
  }
}

console.log("Personal PDF annotation checks passed.");

function annotation({ id, pageNumber = 1, type }) {
  const now = "2026-08-30T00:00:00.000Z";
  return {
    annotationType: type,
    layerType: "personal",
    layerId: "72000000-0000-4000-8000-000000000001",
    createdAt: now,
    geometry: {
      segments: [{ points: [{ x: 0.1, y: 0.2 }, { x: 0.4, y: 0.5 }] }],
    },
    id,
    organizationId,
    pageNumber,
    pieceFileId: fileA,
    style: model.defaultPdfAnnotationStyle(type),
    updatedAt: now,
    userId,
  };
}

function offlineManifest(annotations) {
  return {
    annotations,
    assets: [{
      assetId: fileA,
      assetType: "pdf",
      downloadUrl: `/api/o/${organizationId}/e/${ensembleId}/pieces/${pieceId}/offline-assets/${fileA}`,
      ensembleId,
      expectedSize: 1000,
      logicalGroupId: null,
      membershipId,
      mimeType: "application/pdf",
      organizationId,
      pieceId,
      remoteFingerprint: `sha256:${"a".repeat(64)}`,
      title: "Score revision A",
      userId,
    }],
    ensembleId,
    generatedAt: "2026-08-30T00:00:00.000Z",
    measureMaps: [],
    membershipId,
    mixerSets: [],
    organizationId,
    packageVersion: 1,
    piece: {
      composer: null,
      id: pieceId,
      practiceNote: null,
      slug: "revision-test",
      status: "ready",
      title: "Revision test",
    },
    practiceSections: [],
    userId,
  };
}

async function read(path) {
  return readFile(path, "utf8");
}

async function importBundled(entryPoint) {
  const result = await build({
    absWorkingDir: process.cwd(),
    bundle: true,
    entryPoints: [entryPoint],
    format: "esm",
    platform: "node",
    target: "node22",
    write: false,
    plugins: [{
      name: "pdf-annotations-server-only",
      setup(context) {
        context.onResolve({ filter: /^server-only$/ }, () => ({
          namespace: "pdf-annotations-test", path: "server-only",
        }));
        context.onLoad({ filter: /.*/, namespace: "pdf-annotations-test" }, () => ({
          contents: "export {};", loader: "js",
        }));
      },
    }],
  });
  return import(
    `data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString("base64")}`
  );
}

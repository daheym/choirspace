import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { build } from "esbuild";
import { runLocalPsql, localDatabaseContainer, assertLocalMigrationHistory } from "./local-database-check.mjs";

const container = localDatabaseContainer();
assertLocalMigrationHistory(container);
const fixture = readFileSync("supabase/tests/personal_pdf_annotations_harness.sql", "utf8")
  .split("select pg_catalog.set_config(", 1)[0];
const result = runLocalPsql(fixture + readFileSync("supabase/tests/pdf_annotation_layers_harness.sql", "utf8"), container);
assert.equal((result.match(/LAYERS\|PASS\|/gu) ?? []).length, 23);
console.log(result.trim());

const learningResult = runLocalPsql(
  fixture + readFileSync("supabase/tests/learning_resource_pdf_annotations_harness.sql", "utf8"),
  container,
);
assert.equal(
  (learningResult.match(/LEARNING_PDF_ANNOTATIONS\|PASS\|/gu) ?? []).length,
  14,
);
console.log(learningResult.trim());

const bundled = await build({ entryPoints: ["lib/pdf-annotations/model.ts"], bundle: true, write: false, format: "esm", platform: "node" });
const model = await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString("base64")}`);
assert.deepEqual(model.pdfAnnotationPalette("pen", "shared").colors, ["#878b95", "#ee9393", "#92b1f5"]);
assert.deepEqual(model.pdfAnnotationPalette("highlight", "shared").colors, ["#fef0a3", "#c3f7d6", "#c9e2fe"]);
for (const type of ["pen", "highlight"]) {
  assert.notDeepEqual(model.defaultPdfAnnotationStyle(type), model.defaultPdfAnnotationStyle(type, "shared"));
  assert.equal(model.isPdfAnnotationCreateInput({ id: "72000000-0000-4000-8000-000000000001", annotationType: type, layerType: "foreign", pageNumber: 1, geometry: { points: [{x:0,y:0}] }, style: model.defaultPdfAnnotationStyle(type) }), false);
}
console.log("Layer palette and input validation passed.");

import assert from "node:assert/strict";
import { build } from "esbuild";

const root = process.cwd();
const bundle = await build({
  absWorkingDir: root,
  bundle: true,
  entryPoints: ["lib/supabase/private-storage-key.ts"],
  format: "esm",
  platform: "node",
  target: "node22",
  write: false,
});
const storageKeys = await import(
  `data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString("base64")}`
);

assertKeyContract(storageKeys);
console.log("Managed and legacy private Storage keys passed");

function assertKeyContract({
  buildManagedPrivateStorageKey,
  classifyPrivateStorageKey,
}) {
  const prefix = "00000000-0000-0000-0000-000000000001";
  const otherId = "5a000000-0000-4000-8000-00000000000b";
  const pieceId = "5a200000-0000-4000-8000-000000000001";
  const resourceId = "5a300000-0000-4000-8000-000000000001";
  const objectId = "5a400000-0000-4000-8000-000000000001";
  const common = { resourceId, objectId };
  const targets = [
    buildManagedPrivateStorageKey({ ...common, resourceKind: "piece_file", pieceId, fileName: "Score.PDF" }),
    buildManagedPrivateStorageKey({ ...common, resourceKind: "piece_reference_recording", pieceId, fileName: "Reference.MP3" }),
    buildManagedPrivateStorageKey({ ...common, resourceKind: "learning_resource_pdf", fileName: "Exercise.PDF" }),
    buildManagedPrivateStorageKey({ ...common, resourceKind: "learning_resource_musicxml", fileName: "Exercise.MUSICXML" }),
    buildManagedPrivateStorageKey({ ...common, resourceKind: "learning_resource_audio", fileName: "Exercise.WAV" }),
    buildManagedPrivateStorageKey({ ...common, resourceKind: "concert_recording", fileName: "Concert.MP3" }),
  ];

  for (const target of targets) {
    assert.ok(target.objectName.startsWith(`${prefix}/`));
    assert.equal(target.organizationId, prefix);
    const foreign = target.objectName.replace(prefix, otherId);
    assert.deepEqual(classifyPrivateStorageKey(target.bucket, foreign, target.resourceKind), { namespace: "malformed" });
    assert.deepEqual(
      classifyPrivateStorageKey(target.bucket, target.objectName, target.resourceKind),
      target,
    );
  }

  assert.equal(targets[0].objectName, `${prefix}/pieces/${pieceId}/files/${resourceId}/${objectId}-score.pdf`);
  assert.equal(targets[1].objectName, `${prefix}/pieces/${pieceId}/reference-recordings/${resourceId}/${objectId}-reference.mp3`);
  assert.equal(targets[2].objectName, `${prefix}/learning-resources/${resourceId}/pdf/${objectId}-exercise.pdf`);
  assert.equal(targets[3].objectName, `${prefix}/learning-resources/${resourceId}/musicxml/${objectId}-exercise.musicxml`);
  assert.equal(targets[4].objectName, `${prefix}/learning-resources/${resourceId}/audio/${objectId}-exercise.wav`);
  assert.equal(targets[5].objectName, `${prefix}/concert-recordings/${resourceId}/${objectId}-concert.mp3`);


  const slugA = buildManagedPrivateStorageKey({
    ...common,
    resourceKind: "piece_file",
    pieceId,
    fileName: "same.pdf",
    slug: "old-slug",
  });
  const slugB = buildManagedPrivateStorageKey({
    ...common,
    resourceKind: "piece_file",
    pieceId,
    fileName: "same.pdf",
    slug: "renamed-slug",
  });
  assert.equal(slugA.objectName, slugB.objectName, "mutable slugs changed stable identity");

  const sanitized = buildManagedPrivateStorageKey({
    ...common,
    resourceKind: "concert_recording",
    fileName: "../../escape.mp3",
  });
  assert.equal(sanitized.fileName, "escape.mp3");
  assert.ok(sanitized.objectName.startsWith(`${prefix}/concert-recordings/${resourceId}/`));
  const nestedSanitized = buildManagedPrivateStorageKey({
    ...common,
    resourceKind: "concert_recording",
    fileName: "nested/../../escape.mp3",
  });
  assert.equal(
    nestedSanitized.fileName,
    "nested-escape.mp3",
    "path-like metadata did not remain one safe leaf",
  );


  const legacy = "pieces/legacy-piece/audio/1700000000000-5a400000-0000-4000-8000-000000000001-file.mp3";
  assert.deepEqual(
    classifyPrivateStorageKey("choir-files", legacy, "piece_file"),
    { namespace: "legacy" },
  );
  const malformed = `${prefix}/pieces/not-a-uuid/files/${resourceId}/${objectId}-file.pdf`;
  assert.deepEqual(
    classifyPrivateStorageKey("choir-files", malformed, "piece_file"),
    { namespace: "malformed" },
  );
}

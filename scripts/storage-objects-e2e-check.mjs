import assert from "node:assert/strict";
import { disposableAuthStack } from "./lib/disposable-target.mjs";
import { runLocalPsql } from "./local-database-check.mjs";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import {
  offlineMediaFixture,
  prepareOfflineMediaFixture,
} from "./offline-protected-media-fixture.mjs";

const { container } = disposableAuthStack();
const fixture = await prepareOfflineMediaFixture();
const { API_URL, PUBLISHABLE_KEY, SERVICE_ROLE_KEY } = fixture.status;
const member = client(PUBLISHABLE_KEY);
const manager = client(PUBLISHABLE_KEY);
const service = client(SERVICE_ROLE_KEY);
const intruder = client(PUBLISHABLE_KEY);
const intruderEmail = `storage-rls-no-access-${Date.now()}@example.invalid`;
const intruderPassword = `storage-rls-${randomUUID()}`;
const concertRecordingId = "c1000000-0000-4000-8000-000000000001";
const concertPath = `${fixture.organizationId}/concert-recordings/${concertRecordingId}/${concertRecordingId}-storage-rls.wav`;
const brandingPath = `organization/${fixture.organizationId}/storage-rls-branding.png`;
const signedBrandingPath = `organization/${fixture.organizationId}/storage-rls-signed-upload.png`;
const unboundPath = `${fixture.organizationId}/unbound-storage-rls-enumeration.pdf`;
let intruderId;
let databaseFixtureCreated = false;

try {
  await signIn(member, offlineMediaFixture.email, offlineMediaFixture.password);
  await signIn(manager, offlineMediaFixture.ownerEmail, offlineMediaFixture.ownerPassword);

  const created = await service.auth.admin.createUser({
    email: intruderEmail,
    email_confirm: true,
    password: intruderPassword,
  });
  assert.ifError(created.error);
  intruderId = created.data.user.id;
  await signIn(intruder, intruderEmail, intruderPassword);

  for (const [label, objectName, expectedFragment] of [
    ["pdf", fixture.paths.pdf, "%PDF"],
    ["musicxml", fixture.paths.musicxml, "score-partwise"],
    ["audio", fixture.paths.voice, "RIFF"],
    ["mixer", fixture.paths.accompaniment, "RIFF"],
  ]) {
    await assertSignedDownload(member, "choir-files", objectName, expectedFragment);
    await assertAuthenticatedDownload(
      member,
      "choir-files",
      objectName,
      expectedFragment,
    );
    await assertSigningDenied(intruder, "choir-files", objectName);
    console.log(`STORAGE_OBJECTS_E2E|PASS|${label}_signed_download_and_denial`);
  }

  await assertBatchSignedDownloads(member, "choir-files", [
    [fixture.paths.pdf, "%PDF"],
    [fixture.paths.musicxml, "score-partwise"],
    [fixture.paths.voice, "RIFF"],
    [fixture.paths.accompaniment, "RIFF"],
  ]);
  await benchmarkBatchSignedUrls(member, "choir-files", [
    fixture.paths.pdf,
    fixture.paths.musicxml,
    fixture.paths.voice,
    fixture.paths.accompaniment,
  ]);
  console.log("STORAGE_OBJECTS_E2E|PASS|batch_signed_downloads");

  await upload(service, "choir-files", unboundPath, Buffer.from("private-unbound"),
    "application/pdf");
  await assertSigningDenied(member, "choir-files", unboundPath);
  console.log("STORAGE_OBJECTS_E2E|PASS|unbound_exact_signing_denied");

  await upload(
    service,
    "concert-recordings",
    concertPath,
    wavBytes(),
    "audio/wav",
  );
  createConcertDatabaseFixture(concertPath, concertRecordingId);
  databaseFixtureCreated = true;
  await assertSignedDownload(member, "concert-recordings", concertPath, "RIFF");
  await assertSigningDenied(intruder, "concert-recordings", concertPath);
  console.log("STORAGE_OBJECTS_E2E|PASS|concert_recording_signed_download_and_denial");

  await assertBrandingMutationLifecycle(manager, brandingPath);
  await assertSignedBrandingUpload(manager, signedBrandingPath);
  const publicUrl = service.storage
    .from("organization-branding")
    .getPublicUrl(brandingPath).data.publicUrl;
  const publicResponse = await fetch(publicUrl);
  assert.equal(publicResponse.status, 200);
  assert.equal((await publicResponse.arrayBuffer()).byteLength, pngBytes().length);
  console.log("STORAGE_OBJECTS_E2E|PASS|branding_public_delivery");
  const removedBranding = await manager.storage
    .from("organization-branding")
    .remove([brandingPath]);
  assert.ifError(removedBranding.error);
  const deletedBranding = await service.storage
    .from("organization-branding")
    .download(brandingPath);
  assert.ok(deletedBranding.error, "Authenticated delete left branding bytes behind");
  assert.equal(deletedBranding.data, null);
  console.log("STORAGE_OBJECTS_E2E|PASS|branding_authenticated_delete");

  console.log("Storage-object signed URL, authenticated download, Concert, and branding E2E checks passed.");
} finally {
  await service.storage.from("organization-branding").remove([brandingPath]);
  await service.storage.from("organization-branding").remove([signedBrandingPath]);
  await service.storage.from("concert-recordings").remove([concertPath]);
  await service.storage.from("choir-files").remove([unboundPath]);
  if (databaseFixtureCreated) removeConcertDatabaseFixture(concertRecordingId);
  if (intruderId) {
    const removed = await service.auth.admin.deleteUser(intruderId);
    assert.ifError(removed.error);
  }
}

function client(key) {
  return createClient(API_URL, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

async function signIn(target, email, password) {
  const result = await target.auth.signInWithPassword({ email, password });
  assert.ifError(result.error);
}

async function upload(target, bucket, objectName, bytes, contentType) {
  const result = await target.storage.from(bucket).upload(objectName, bytes, {
    cacheControl: "60",
    contentType,
    upsert: true,
  });
  assert.ifError(result.error);
}

async function assertBrandingMutationLifecycle(target, objectName) {
  const bucket = "organization-branding";
  const created = await target.storage.from(bucket).upload(objectName, pngBytes(), {
    cacheControl: "60",
    contentType: "image/png",
    upsert: false,
  });
  assert.ifError(created.error);

  const upserted = await target.storage.from(bucket).upload(objectName, pngBytes(), {
    cacheControl: "120",
    contentType: "image/png",
    upsert: true,
  });
  assert.ifError(upserted.error);

  const updated = await target.storage.from(bucket).update(objectName, pngBytes(), {
    cacheControl: "180",
    contentType: "image/png",
    upsert: true,
  });
  assert.ifError(updated.error);
  console.log("STORAGE_OBJECTS_E2E|PASS|branding_upload_upsert_update");
}

async function assertSignedBrandingUpload(target, objectName) {
  const bucket = target.storage.from("organization-branding");
  const signed = await bucket.createSignedUploadUrl(objectName, { upsert: false });
  assert.ifError(signed.error);
  assert.ok(signed.data?.token, "Missing signed-upload token");

  const uploaded = await bucket.uploadToSignedUrl(
    objectName,
    signed.data.token,
    pngBytes(),
    { contentType: "image/png", upsert: false },
  );
  assert.ifError(uploaded.error);

  const publicUrl = bucket.getPublicUrl(objectName).data.publicUrl;
  const response = await fetch(publicUrl);
  assert.equal(response.status, 200);
  assert.equal((await response.arrayBuffer()).byteLength, pngBytes().length);

  const removed = await bucket.remove([objectName]);
  assert.ifError(removed.error);
  console.log("STORAGE_OBJECTS_E2E|PASS|branding_signed_upload");
}

async function assertSignedDownload(target, bucket, objectName, expectedFragment) {
  const signed = await target.storage.from(bucket).createSignedUrl(objectName, 60);
  assert.ifError(signed.error);
  assert.ok(signed.data?.signedUrl, `Missing signed URL for ${bucket}/${objectName}`);
  const response = await fetch(signed.data.signedUrl);
  assert.equal(response.status, 200);
  const body = Buffer.from(await response.arrayBuffer());
  assert.ok(body.includes(Buffer.from(expectedFragment)), `Unexpected ${bucket} bytes`);
}

async function assertAuthenticatedDownload(
  target,
  bucket,
  objectName,
  expectedFragment,
) {
  const downloaded = await target.storage.from(bucket).download(objectName);
  assert.ifError(downloaded.error);
  assert.ok(downloaded.data, `Missing authenticated download for ${bucket}/${objectName}`);
  const body = Buffer.from(await downloaded.data.arrayBuffer());
  assert.ok(body.includes(Buffer.from(expectedFragment)), `Unexpected ${bucket} bytes`);
}

async function assertBatchSignedDownloads(target, bucket, entries) {
  const signed = await target.storage
    .from(bucket)
    .createSignedUrls(entries.map(([objectName]) => objectName), 60);
  assert.ifError(signed.error);
  assert.equal(signed.data?.length, entries.length);

  for (const [index, [objectName, expectedFragment]] of entries.entries()) {
    const item = signed.data[index];
    assert.equal(item.path, objectName);
    assert.ok(item.signedUrl, `Missing batch signed URL for ${bucket}/${objectName}`);
    const response = await fetch(item.signedUrl);
    assert.equal(response.status, 200);
    const body = Buffer.from(await response.arrayBuffer());
    assert.ok(body.includes(Buffer.from(expectedFragment)), `Unexpected ${bucket} bytes`);
  }
}

async function benchmarkBatchSignedUrls(target, bucket, objectNames) {
  for (const batchSize of [1, 10, 50, 100, 500]) {
    const batch = Array.from(
      { length: batchSize },
      (_, index) => objectNames[index % objectNames.length],
    );
    const startedAt = performance.now();
    const signed = await target.storage.from(bucket).createSignedUrls(batch, 60);
    const elapsedMs = performance.now() - startedAt;
    assert.ifError(signed.error);
    assert.equal(signed.data?.length, batchSize);
    assert.ok(signed.data.every((item) => item.signedUrl));
    console.log(
      `STORAGE_OBJECTS_E2E|METRIC|sign_many_http|batch=${batchSize}`
      + `|unique=${objectNames.length}|ms=${elapsedMs.toFixed(2)}`,
    );
  }
}

async function assertSigningDenied(target, bucket, objectName) {
  const signed = await target.storage.from(bucket).createSignedUrl(objectName, 60);
  assert.ok(signed.error, `Unauthorized signer received ${bucket}/${objectName}`);
  assert.equal(signed.data, null);
}

function createConcertDatabaseFixture(objectName, recordingId) {
  psql(`
    begin;
    set session_replication_role = replica;
    insert into public.recordings (
      id, project_id, piece_id, title, recording_type,
      storage_path, is_published
    ) values (
      '${recordingId}',  '${fixture.concertId}', null,
      'Storage RLS recording', 'audio', '${objectName}', true
    );
    insert into private.storage_object_bindings (
      bucket_id, object_name, resource_kind, resource_id,
      state, finalized_at, historical_migration_id, object_size_bytes
    ) values (
      'concert-recordings', '${objectName}',
      'concert_recording', '${recordingId}', 'finalized',
      pg_catalog.clock_timestamp(), 'c1000000-0000-4000-8000-000000000002',
      ${wavBytes().length}
    );
    reset session_replication_role;
    commit;
  `);
}

function removeConcertDatabaseFixture(recordingId) {
  psql(`
    begin;
    set session_replication_role = replica;
    delete from private.storage_object_bindings
    where resource_kind = 'concert_recording' and resource_id = '${recordingId}';
    delete from public.recordings where id = '${recordingId}';
    reset session_replication_role;
    commit;
  `);
}

function psql(sql) {
  runLocalPsql(sql, container);
}

function wavBytes() {
  return Buffer.from([
    0x52, 0x49, 0x46, 0x46, 0x24, 0, 0, 0, 0x57, 0x41, 0x56, 0x45,
    0x66, 0x6d, 0x74, 0x20, 16, 0, 0, 0, 1, 0, 1, 0,
    0x40, 0x1f, 0, 0, 0x40, 0x1f, 0, 0, 1, 0, 8, 0,
    0x64, 0x61, 0x74, 0x61, 0, 0, 0, 0,
  ]);
}

function pngBytes() {
  return Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    "base64",
  );
}

import { randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { disposableAuthStack } from "./lib/disposable-target.mjs";
import { createClient } from "@supabase/supabase-js";
import {
  musicXmlPlaybackCompilerVersion,
  musicXmlPlaybackSchemaVersion,
} from "../lib/musicxml-playback/types.ts";

function temporaryLogin(role) {
  // Playwright workers and child fixture writers must share this runner's login.
  const key = "CHOIRSPACE_E2E_" + role.toUpperCase();
  return process.env[key] ??= "Local!" + randomBytes(24).toString("base64url") + "4";
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const musicXmlE2eUploadTitles = ["E2E MusicXML upload", "E2E XML upload"];

export const offlineMediaFixture = Object.freeze({
  accompanimentFileId: "92000000-0000-4000-8000-000000000004",
  accompanimentTrackId: "93000000-0000-4000-8000-000000000003",
  bothEnsemblePieceId: "91000000-0000-4000-8000-000000000014",
  bothMusicXmlFileId: "92000000-0000-4000-8000-000000000008",
  bothPdfFileId: "92000000-0000-4000-8000-000000000007",
  bothPieceId: "91000000-0000-4000-8000-000000000013",
  concertId: "95000000-0000-4000-8000-000000000001",
  email: "offline-media-e2e@example.invalid",
  ensembleId: "91000000-0000-4000-8000-000000000003",
  ensembleMembershipId: "91000000-0000-4000-8000-000000000004",
  ensemblePieceId: "91000000-0000-4000-8000-000000000007",
  mapEntryIds: [
    "93000000-0000-4000-8000-000000000005",
    "93000000-0000-4000-8000-000000000006",
  ],
  measureMapId: "93000000-0000-4000-8000-000000000004",
  membershipId: "91000000-0000-4000-8000-000000000002",
  mixerSetId: "93000000-0000-4000-8000-000000000001",
  musicXmlEnsemblePieceId: "91000000-0000-4000-8000-000000000012",
  musicXmlFileId: "92000000-0000-4000-8000-000000000006",
  musicXmlPieceId: "91000000-0000-4000-8000-000000000011",
  organizationId: "00000000-0000-0000-0000-000000000001",
  ownerEmail: "offline-media-owner@example.invalid",
  ownerMembershipId: "91000000-0000-4000-8000-000000000008",
  ownerPassword: temporaryLogin("owner"),
  password: temporaryLogin("member"),
  privacyEmail: "offline-media-privacy-e2e@example.invalid",
  privacyEnsembleMembershipId: "91000000-0000-4000-8000-000000000009",
  privacyMembershipId: "91000000-0000-4000-8000-000000000010",
  privacyPassword: temporaryLogin("privacy"),
  pdfFileId: "92000000-0000-4000-8000-000000000001",
  pieceId: "91000000-0000-4000-8000-000000000006",
  pieceSlug: "offline-protected-media-fixture",
  traditionalFileId: "92000000-0000-4000-8000-000000000002",
  traditionalRevisionBFileId: "92000000-0000-4000-8000-000000000005",
  voiceFileId: "92000000-0000-4000-8000-000000000003",
  voiceGroupId: "91000000-0000-4000-8000-000000000005",
  voiceTrackId: "93000000-0000-4000-8000-000000000002",
});

const fixturePaths = Object.freeze({
  accompaniment: storagePath(
    offlineMediaFixture.accompanimentFileId,
    "94000000-0000-4000-8000-000000000004-accompaniment.wav",
  ),
  pdf: storagePath(
    offlineMediaFixture.pdfFileId,
    "94000000-0000-4000-8000-000000000001-score.pdf",
  ),
  musicxml: storagePath(
    offlineMediaFixture.musicXmlFileId,
    "94000000-0000-4000-8000-000000000006-score.musicxml",
    offlineMediaFixture.musicXmlPieceId,
  ),
  bothMusicxml: storagePath(
    offlineMediaFixture.bothMusicXmlFileId,
    "94000000-0000-4000-8000-000000000008-score.musicxml",
    offlineMediaFixture.bothPieceId,
  ),
  bothPdf: storagePath(
    offlineMediaFixture.bothPdfFileId,
    "94000000-0000-4000-8000-000000000007-score.pdf",
    offlineMediaFixture.bothPieceId,
  ),
  voice: storagePath(
    offlineMediaFixture.voiceFileId,
    "94000000-0000-4000-8000-000000000003-voice.wav",
  ),
});

let localStatus;

export function readLocalSupabaseStatus() {
  localStatus ??= disposableAuthStack().status;
  return localStatus;
}

export async function prepareOfflineMediaFixture() {
  const status = readLocalSupabaseStatus();
  const service = createClient(status.API_URL, status.SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const user = await ensureFixtureUser(
    service,
    offlineMediaFixture.email,
    offlineMediaFixture.password,
  );
  const owner = await ensureFixtureUser(
    service,
    offlineMediaFixture.ownerEmail,
    offlineMediaFixture.ownerPassword,
  );
  const privacyUser = await ensureFixtureUser(
    service,
    offlineMediaFixture.privacyEmail,
    offlineMediaFixture.privacyPassword,
  );
  seedDatabase(status.DB_URL, user.id, owner.id, privacyUser.id);
  await cleanupMusicXmlE2eUploadsWithOwner(status);
  await resetMusicXmlE2eMappingsWithOwner(status);

  const authenticated = createClient(status.API_URL, status.PUBLISHABLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { error: signInError } = await authenticated.auth.signInWithPassword({
    email: offlineMediaFixture.email,
    password: offlineMediaFixture.password,
  });
  if (signInError) {
    throw new Error(`offline_media_fixture_sign_in_failed:${signInError.message}`);
  }

  const pdf = readFileSync(
    path.join(root, "scripts", "fixtures", "offline-protected-media-fixture.pdf"),
  );
  const revisionRows = await readTraditionalRevisionRows(authenticated);
  const currentA = revisionRows.find((row) => row.id === offlineMediaFixture.traditionalFileId);
  await removeAuthorizedFixtureObject(
    authenticated,
    offlineMediaFixture.traditionalRevisionBFileId,
  );
  const traditionalPath = currentA?.storage_path ?? traditionalStoragePath(
    "a",
    nextTraditionalGeneration(status.DB_URL),
  );
  const objects = [
    {
      bytes: pdf,
      contentType: "application/pdf",
      fileId: offlineMediaFixture.pdfFileId,
      fileType: "pdf",
      isSheetMusic: true,
      objectName: fixturePaths.pdf,
      sortOrder: 1,
      title: "Fixture score",
    },
    {
      bytes: Buffer.from(concertMusicXml, "utf8"),
      contentType: "application/vnd.recordare.musicxml+xml",
      fileId: offlineMediaFixture.musicXmlFileId,
      fileType: "musicxml",
      isSheetMusic: true,
      objectName: fixturePaths.musicxml,
      pieceId: offlineMediaFixture.musicXmlPieceId,
      sortOrder: 1,
      title: "Fixture interactive score",
    },
    {
      bytes: pdf,
      contentType: "application/pdf",
      fileId: offlineMediaFixture.bothPdfFileId,
      fileType: "pdf",
      isSheetMusic: true,
      objectName: fixturePaths.bothPdf,
      pieceId: offlineMediaFixture.bothPieceId,
      sortOrder: 1,
      title: "Dual-format PDF score",
    },
    {
      bytes: Buffer.from(concertMusicXml, "utf8"),
      contentType: "application/vnd.recordare.musicxml+xml",
      fileId: offlineMediaFixture.bothMusicXmlFileId,
      fileType: "musicxml",
      isSheetMusic: true,
      objectName: fixturePaths.bothMusicxml,
      pieceId: offlineMediaFixture.bothPieceId,
      sortOrder: 2,
      title: "Dual-format interactive score",
    },
    {
      bytes: createWav({ frequency: 440 }),
      contentType: "audio/wav",
      fileId: offlineMediaFixture.traditionalFileId,
      fileType: "audio",
      isSheetMusic: false,
      objectName: traditionalPath,
      sortOrder: 1,
      title: "Traditional playback",
    },
    {
      bytes: createWav({ frequency: 523.25 }),
      contentType: "audio/wav",
      fileId: offlineMediaFixture.voiceFileId,
      fileType: "audio",
      isSheetMusic: false,
      objectName: fixturePaths.voice,
      sortOrder: 2,
      title: "Soprano mixer track",
    },
    {
      bytes: createWav({ frequency: 329.63 }),
      contentType: "audio/wav",
      fileId: offlineMediaFixture.accompanimentFileId,
      fileType: "audio",
      isSheetMusic: false,
      objectName: fixturePaths.accompaniment,
      sortOrder: 3,
      title: "Piano mixer track",
    },
  ];
  await uploadAuthorizedFixtureObjects(authenticated, objects);
  seedPlaybackMetadata(status.DB_URL, user.id);
  return {
    ...offlineMediaFixture,
    paths: { ...fixturePaths, traditional: traditionalPath },
    status,
    userId: user.id,
    privacyUserId: privacyUser.id,
  };
}

export async function cleanupMusicXmlE2eUploads() {
  const status = readLocalSupabaseStatus();
  await cleanupMusicXmlE2eUploadsWithOwner(status);
}

export async function resetMusicXmlE2eMappings() {
  const status = readLocalSupabaseStatus();
  await resetMusicXmlE2eMappingsWithOwner(status);
}

async function resetMusicXmlE2eMappingsWithOwner(status) {
  const ownerClient = createClient(status.API_URL, status.PUBLISHABLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { error: signInError } = await ownerClient.auth.signInWithPassword({
    email: offlineMediaFixture.ownerEmail,
    password: offlineMediaFixture.ownerPassword,
  });
  if (signInError) {
    throw new Error(`musicxml_e2e_mapping_cleanup_sign_in_failed:${signInError.message}`);
  }
  const { error: deleteError } = await ownerClient
    .from("musicxml_part_mappings")
    .delete()
    .eq("piece_file_id", offlineMediaFixture.musicXmlFileId);
  if (deleteError) {
    throw new Error(`musicxml_e2e_mapping_cleanup_failed:${deleteError.message}`);
  }
}

async function cleanupMusicXmlE2eUploadsWithOwner(status) {
  const ownerClient = createClient(status.API_URL, status.PUBLISHABLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { error: signInError } = await ownerClient.auth.signInWithPassword({
    email: offlineMediaFixture.ownerEmail,
    password: offlineMediaFixture.ownerPassword,
  });
  if (signInError) {
    throw new Error(`musicxml_e2e_cleanup_sign_in_failed:${signInError.message}`);
  }
  await cleanupMusicXmlE2eUploadsWithClient(ownerClient);
}

async function cleanupMusicXmlE2eUploadsWithClient(service) {
  const { data: files, error: readError } = await service
    .from("piece_files")
    .select("id, storage_path")
    .in("title", musicXmlE2eUploadTitles);
  if (readError) {
    throw new Error(`musicxml_e2e_cleanup_read_failed:${readError.message}`);
  }
  if (!files?.length) return;

  for (const file of files) {
    const { error: deleteError } = await service
      .from("piece_files")
      .delete()
      .eq("id", file.id);
    if (deleteError) {
      throw new Error(`musicxml_e2e_cleanup_metadata_failed:${deleteError.message}`);
    }

    const { data: cleanup, error: cleanupError } = await service.rpc(
      "begin_storage_object_cleanup",
      {
        target_bucket_id: "choir-files",
        target_object_name: file.storage_path,

      },
    );
    if (
      cleanupError ||
      !cleanup ||
      typeof cleanup !== "object" ||
      typeof cleanup.cleanupToken !== "string" ||
      typeof cleanup.cleanupGeneration !== "number"
    ) {
      throw new Error(
        `musicxml_e2e_cleanup_begin_failed:${cleanupError?.message ?? "invalid_identity"}`,
      );
    }

    const { error: storageError } = await service.storage
      .from("choir-files")
      .remove([file.storage_path]);
    if (storageError) {
      throw new Error(`musicxml_e2e_cleanup_storage_failed:${storageError.message}`);
    }

    const { error: retireError } = await service.rpc(
      "retire_storage_object_binding",
      {
        target_bucket_id: "choir-files",
        target_cleanup_generation: cleanup.cleanupGeneration,
        target_cleanup_token: cleanup.cleanupToken,
        target_object_name: file.storage_path,

      },
    );
    if (retireError) {
      throw new Error(`musicxml_e2e_cleanup_retire_failed:${retireError.message}`);
    }
  }
}

export async function replaceTraditionalFixtureWithRevisionB() {
  const status = readLocalSupabaseStatus();
  promoteFixtureUploader(status.DB_URL);
  const authenticated = createClient(status.API_URL, status.PUBLISHABLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { error: signInError } = await authenticated.auth.signInWithPassword({
    email: offlineMediaFixture.email,
    password: offlineMediaFixture.password,
  });
  if (signInError) {
    downgradeFixtureMember(status.DB_URL);
    throw new Error(`offline_media_fixture_sign_in_failed:${signInError.message}`);
  }
  try {
    const revisionRows = await readTraditionalRevisionRows(authenticated);
    const currentA = revisionRows.find(
      (row) => row.id === offlineMediaFixture.traditionalFileId,
    );
    if (!currentA) {
      throw new Error("offline_media_fixture_revision_a_missing");
    }
    await removeAuthorizedFixtureObject(
      authenticated,
      offlineMediaFixture.traditionalRevisionBFileId,
    );
    const newPath = traditionalStoragePath("b", nextTraditionalGeneration(status.DB_URL));
    const bytes = createWav({ frequency: 659.25 });
    const { data: reservationToken, error: reservationError } = await authenticated.rpc(
      "reserve_storage_object_upload", {
        target_bucket_id: "choir-files",
        target_object_name: newPath,

        target_reserved_size_bytes: bytes.byteLength,
        target_resource_kind: "piece_file",
      },
    );
    if (reservationError || !reservationToken) throw new Error(`offline_media_fixture_reservation_failed:${reservationError?.message}`);
    const { error: uploadError } = await authenticated.storage.from("choir-files").upload(
      newPath, bytes, { contentType: "audio/wav", upsert: false },
    );
    if (uploadError) throw new Error(`offline_media_fixture_upload_failed:${uploadError.message}`);
    const { error: finalizationError } = await authenticated.rpc("finalize_storage_object_upload", {
      target_bucket_id: "choir-files",
      target_object_name: newPath,

      target_reservation_token: reservationToken,
      target_resource_id: offlineMediaFixture.traditionalFileId,
      target_resource_kind: "piece_file",
    });
    if (finalizationError) throw new Error(`offline_media_fixture_finalization_failed:${finalizationError.message}`);
    const { error: updateError } = await authenticated.from("piece_files")
      .update({ storage_path: newPath })
      .eq("id", offlineMediaFixture.traditionalFileId);
    if (updateError) throw new Error(`offline_media_fixture_metadata_failed:${updateError.message}`);
    const updated = (await readTraditionalRevisionRows(authenticated)).find(
      (row) => row.id === offlineMediaFixture.traditionalFileId,
    );
    if (!updated || updated.storage_path !== newPath ||
      updated.created_at !== currentA.created_at || updated.file_type !== currentA.file_type) {
      throw new Error("offline_media_fixture_in_place_replacement_invalid");
    }
    await removeAuthorizedFixtureStorageObject(authenticated, currentA.storage_path);
  } finally {
    downgradeFixtureMember(status.DB_URL);
  }
}

export async function prepareAccessFixtures() {
  const { status } = await prepareOfflineMediaFixture();
  const service = createClient(status.API_URL, status.SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const accounts = {};
  for (const kind of ["pending", "inactive", "guest", "admin"]) {
    const email = `access-${kind}@example.invalid`;
    const password = temporaryLogin(kind);
    const user = await ensureFixtureUser(service, email, password);
    psql(status.DB_URL, `insert into public.organization_memberships
      (id, user_id, email_normalized, display_name, role, status, onboarding_method, account_setup_status)
      values (gen_random_uuid(), '${user.id}', ${sqlText(email)}, 'Access fixture',
        '${["guest", "admin"].includes(kind) ? kind : "member"}', '${["guest", "admin"].includes(kind) ? "active" : kind}', 'admin_created', 'ready')
      on conflict (user_id) do update set role=excluded.role, status=excluded.status;`);
    accounts[kind] = { email, password };
  }
  return { status, accounts };
}

async function ensureFixtureUser(service, email, password) {
  let page = 1;
  let existing = null;
  do {
    const { data, error } = await service.auth.admin.listUsers({ page, perPage: 100 });
    if (error) throw error;
    existing = data.users.find((user) => user.email === email) ?? null;
    if (existing || data.users.length < 100) break;
    page += 1;
  } while (page < 20);

  if (existing) {
    const { data, error } = await service.auth.admin.updateUserById(existing.id, {
      email_confirm: true,
      password,
      user_metadata: {
        ...existing.user_metadata,
        account_onboarding_version: 1,
        locale: "en",
      },
    });
    if (error || !data.user) throw error ?? new Error("offline_media_fixture_user_missing");
    return data.user;
  }
  const { data, error } = await service.auth.admin.createUser({
    email,
    email_confirm: true,
    password,
    user_metadata: { account_onboarding_version: 1, locale: "en" },
  });
  if (error || !data.user) throw error ?? new Error("offline_media_fixture_user_missing");
  return data.user;
}

function seedDatabase(databaseUrl, userId, ownerUserId, privacyUserId) {
  const f = offlineMediaFixture;
  psql(databaseUrl, `
    begin;
    select pg_catalog.set_config('request.jwt.claim.sub', '${ownerUserId}', true);
    insert into public.choir (id, slug, name, status)
    values ('00000000-0000-0000-0000-000000000001', 'choirspace', 'Choirspace', 'active')
    on conflict (id) do nothing;
    insert into public.organization_settings
      (id, organization_name, organization_short_name, locale, timezone, is_active)
    values ('00000000-0000-0000-0000-000000000001', 'Choirspace', 'Choirspace', 'en', 'Europe/Berlin', true)
    on conflict (id) do nothing;
    insert into public.ensembles (id, name, short_name, status, sort_order)
    values ('${f.ensembleId}', 'Ensemble A1', 'A1', 'active', 1)
    on conflict (id) do update set name = excluded.name, status = excluded.status;
    insert into public.voice_groups
      (id, ensemble_id, name, short_name, sort_order, is_active)
    values ('${f.voiceGroupId}', '${f.ensembleId}', 'Sopran II', 'S2', 2, true)
    on conflict (id) do update set name = excluded.name, is_active = true;
    insert into public.organization_memberships
      (id, user_id, email_normalized, display_name, role, status,
       approved_at, onboarding_method, account_setup_status)
    values
      ('${f.ownerMembershipId}', '${ownerUserId}', ${sqlText(f.ownerEmail)},
       'Admin A', 'owner', 'active', now(), 'admin_created', 'ready'),
      ('${f.membershipId}', '${userId}', ${sqlText(f.email)},
       'Member A1', 'admin', 'active', now(), 'admin_created', 'ready'),
      ('${f.privacyMembershipId}', '${privacyUserId}', ${sqlText(f.privacyEmail)},
       'Member A2', 'member', 'active', now(), 'admin_created', 'ready')
    on conflict (id) do update set
      user_id = excluded.user_id,
      email_normalized = excluded.email_normalized,
      display_name = excluded.display_name,
      role = excluded.role,
      status = 'active',
      account_setup_status = 'ready';
    insert into public.ensemble_memberships
      (id, organization_membership_id, ensemble_id, voice_group_id)
    values ('${f.ensembleMembershipId}', '${f.membershipId}',
      '${f.ensembleId}', '${f.voiceGroupId}'),
      ('${f.privacyEnsembleMembershipId}', '${f.privacyMembershipId}',
      '${f.ensembleId}', '${f.voiceGroupId}')
    on conflict (id) do update set voice_group_id = excluded.voice_group_id;
    insert into public.profiles
      (id, membership_id, email_normalized,
       display_name, role, status, onboarding_method, account_setup_status, approved_at)
    values
      ('${ownerUserId}', '${f.ownerMembershipId}',
       ${sqlText(f.ownerEmail)}, 'Admin A', 'admin', 'active',
       'admin_created', 'ready', now()),
      ('${userId}', '${f.membershipId}',
       ${sqlText(f.email)}, 'Member A1', 'admin', 'active',
       'admin_created', 'ready', now()),
      ('${privacyUserId}', '${f.privacyMembershipId}',
       ${sqlText(f.privacyEmail)}, 'Member A2', 'member', 'active',
       'admin_created', 'ready', now())
    on conflict (membership_id) do update set membership_id = excluded.membership_id,
      role = excluded.role, status = 'active', account_setup_status = 'ready';
    insert into public.pieces
      (id, title, slug, composer, status, practice_note, is_visible, sort_order)
    values ('${f.pieceId}', 'Offline Protected Media Fixture',
      '${f.pieceSlug}', 'Choirspace QA', 'ready',
      'Real private PDF, traditional playback, mixer tracks, and Measure Map.', true, 1)
    on conflict (id) do update set title = excluded.title, status = 'ready',
      practice_note = excluded.practice_note, updated_at = now();
    insert into public.pieces
      (id, title, slug, composer, status, practice_note, is_visible, sort_order)
    values ('${f.musicXmlPieceId}', 'MusicXML Finale',
      'musicxml-finale', 'Choirspace QA', 'ready',
      'Interactive score for the mixed-format Concert Mode fixture.', true, 2)
    on conflict (id) do update set title = excluded.title, status = 'ready',
      practice_note = excluded.practice_note, updated_at = now();
    insert into public.pieces
      (id, title, slug, composer, status, practice_note, is_visible, sort_order)
    values ('${f.bothPieceId}', 'Dual-format Ambiguity',
      'dual-format-ambiguity', 'Choirspace QA', 'ready',
      'Contains both PDF and MusicXML scores for deterministic ambiguity QA.', true, 3)
    on conflict (id) do update set title = excluded.title, status = 'ready',
      practice_note = excluded.practice_note, updated_at = now();
    delete from public.pdf_annotations
    where piece_file_id in (select id from public.piece_files where piece_id in ('${f.pieceId}', '${f.musicXmlPieceId}', '${f.bothPieceId}'));
    delete from public.pdf_annotation_layers
    where piece_file_id in (select id from public.piece_files where piece_id in ('${f.pieceId}', '${f.musicXmlPieceId}', '${f.bothPieceId}'));
    insert into public.ensemble_pieces
      (id, ensemble_id, piece_id, status, sort_order)
    values ('${f.ensemblePieceId}', '${f.ensembleId}', '${f.pieceId}', 'active', 1)
    on conflict (id) do update set status = 'active';
    insert into public.ensemble_pieces
      (id, ensemble_id, piece_id, status, sort_order)
    values ('${f.musicXmlEnsemblePieceId}', '${f.ensembleId}',
      '${f.musicXmlPieceId}', 'active', 2)
    on conflict (id) do update set status = 'active';
    insert into public.ensemble_pieces
      (id, ensemble_id, piece_id, status, sort_order)
    values ('${f.bothEnsemblePieceId}', '${f.ensembleId}',
      '${f.bothPieceId}', 'active', 3)
    on conflict (id) do update set status = 'active';
    insert into public.projects
      (id, title, slug, starts_at, is_published)
    values ('${f.concertId}', 'Mixed Format Concert',
      'mixed-format-concert', now() + interval '1 day', true)
    on conflict (id) do update set title = excluded.title,
      starts_at = excluded.starts_at, is_published = true;
    insert into public.project_ensembles
      (id, project_id, ensemble_id)
    values ('95000000-0000-4000-8000-000000000002', '${f.concertId}', '${f.ensembleId}')
    on conflict (id) do update set project_id = excluded.project_id,
      ensemble_id = excluded.ensemble_id;
    delete from public.concert_program_items
    where concert_id = '${f.concertId}'::uuid;
    insert into public.concert_program_items
      (id, concert_id, item_type, piece_id, title, sort_order, is_encore)
    values
      ('96000000-0000-4000-8000-000000000001', '${f.concertId}', 'piece', '${f.pieceId}', null, 10, false),
      ('96000000-0000-4000-8000-000000000002', '${f.concertId}', 'piece', '${f.musicXmlPieceId}', null, 20, false),
      ('96000000-0000-4000-8000-000000000003', '${f.concertId}', 'break', null, 'Intermission', 30, false),
      ('96000000-0000-4000-8000-000000000004', '${f.concertId}', 'piece', '${f.pieceId}', null, 40, true),
      ('96000000-0000-4000-8000-000000000005', '${f.concertId}', 'piece', '${f.musicXmlPieceId}', null, 50, false);
    commit;
  `);
}

async function uploadAuthorizedFixtureObjects(client, objects) {
  for (const object of objects) {
    const { data: existing, error: existingError } = await client
      .from("piece_files")
      .select("id")
      .eq("id", object.fileId)
      .maybeSingle();
    if (existingError) {
      throw new Error(`offline_media_fixture_lookup_failed:${existingError.message}`);
    }

    let reservationToken = null;
    if (!existing) {
      const { data, error } = await client.rpc("reserve_storage_object_upload", {
        target_bucket_id: "choir-files",
        target_object_name: object.objectName,

        target_reserved_size_bytes: object.bytes.byteLength,
        target_resource_kind: "piece_file",
      });
      if (error || !data) {
        throw new Error(`offline_media_fixture_reservation_failed:${error?.message ?? "missing_token"}`);
      }
      reservationToken = data;
    }

    if (!existing) {
      const { error: uploadError } = await client.storage.from("choir-files").upload(
        object.objectName,
        object.bytes,
        { contentType: object.contentType, upsert: false },
      );
      if (uploadError) {
        throw new Error(`offline_media_fixture_upload_failed:${uploadError.message}`);
      }
    }

    const row = {
      created_at: object.createdAt ?? "2026-08-29T10:00:00.000Z",
      file_type: object.fileType,
      id: object.fileId,
      is_musicxml_playback: object.fileId === offlineMediaFixture.musicXmlFileId,
      is_musicxml_score_following: object.fileId === offlineMediaFixture.musicXmlFileId,
      is_sheet_music: object.isSheetMusic,

      piece_id: object.pieceId ?? offlineMediaFixture.pieceId,
      sort_order: object.sortOrder,
      storage_path: object.objectName,
      title: object.title,
    };
    const metadataQuery = existing
      ? client.from("piece_files").update(row).eq("id", object.fileId)
      : client.from("piece_files").insert(row);
    const { error: metadataError } = await metadataQuery;
    if (metadataError) {
      throw new Error(`offline_media_fixture_metadata_failed:${metadataError.message}`);
    }

    if (object.fileId === offlineMediaFixture.musicXmlFileId) {
      const { error: analysisError } = await client
        .from("musicxml_playback_analyses")
        .upsert({
          analysis_error_code: null,
          compiler_version: musicXmlPlaybackCompilerVersion,
          detected_parts: [],

          piece_file_id: object.fileId,
          playable: true,
          reasons: [],
          schema_version: musicXmlPlaybackSchemaVersion,
          source_revision: object.objectName,
          status: "ready_with_limitations",
          warnings: ["source_note_ids_unavailable"],
        }, { onConflict: "piece_file_id" });
      if (analysisError) {
        throw new Error(`offline_media_fixture_analysis_failed:${analysisError.message}`);
      }
    }

    if (reservationToken) {
      const { error: finalizationError } = await client.rpc(
        "finalize_storage_object_upload",
        {
          target_bucket_id: "choir-files",
          target_object_name: object.objectName,

          target_reservation_token: reservationToken,
          target_resource_id: object.fileId,
          target_resource_kind: "piece_file",
        },
      );
      if (finalizationError) {
        throw new Error(`offline_media_fixture_finalization_failed:${finalizationError.message}`);
      }
    }
  }
}

async function readTraditionalRevisionRows(client) {
  const { data, error } = await client
    .from("piece_files")
    .select("id, storage_path, created_at, file_type")
    .in("id", [
      offlineMediaFixture.traditionalFileId,
      offlineMediaFixture.traditionalRevisionBFileId,
    ]);
  if (error) {
    throw new Error(`offline_media_fixture_revision_lookup_failed:${error.message}`);
  }
  return data ?? [];
}

async function removeAuthorizedFixtureObject(client, fileId) {
  const { data: existing, error: existingError } = await client
    .from("piece_files")
    .select("id, storage_path")
    .eq("id", fileId)
    .maybeSingle();
  if (existingError) {
    throw new Error(`offline_media_fixture_cleanup_lookup_failed:${existingError.message}`);
  }
  if (!existing) return;
  const objectName = existing.storage_path;

  const { error: deleteError } = await client
    .from("piece_files")
    .delete()
    .eq("id", fileId);
  if (deleteError) {
    throw new Error(`offline_media_fixture_cleanup_metadata_failed:${deleteError.message}`);
  }

  await removeAuthorizedFixtureStorageObject(client, objectName);
}

async function removeAuthorizedFixtureStorageObject(client, objectName) {

  const { data: cleanup, error: cleanupError } = await client.rpc(
    "begin_storage_object_cleanup",
    {
      target_bucket_id: "choir-files",
      target_object_name: objectName,

    },
  );
  if (
    cleanupError ||
    !cleanup ||
    typeof cleanup.cleanupToken !== "string" ||
    !Number.isInteger(cleanup.cleanupGeneration)
  ) {
    throw new Error(
      `offline_media_fixture_cleanup_begin_failed:${cleanupError?.message ?? "invalid_cleanup_identity"}`,
    );
  }

  const { error: removeError } = await client.storage.from("choir-files").remove([objectName]);
  if (removeError) {
    throw new Error(`offline_media_fixture_cleanup_storage_failed:${removeError.message}`);
  }
  const { error: retireError } = await client.rpc("retire_storage_object_binding", {
    target_bucket_id: "choir-files",
    target_cleanup_generation: cleanup.cleanupGeneration,
    target_cleanup_token: cleanup.cleanupToken,
    target_object_name: objectName,

  });
  if (retireError) {
    throw new Error(`offline_media_fixture_cleanup_retire_failed:${retireError.message}`);
  }
}

function seedPlaybackMetadata(databaseUrl, userId) {
  const f = offlineMediaFixture;
  psql(databaseUrl, `
    begin;
    delete from public.measure_time_maps
    where piece_id = '${f.pieceId}'::uuid
      and audio_file_id = '${f.voiceFileId}'::uuid
      and id <> '${f.measureMapId}'::uuid;
    insert into public.measure_time_maps
      (id, piece_id, audio_file_id, source, playback_order_string,
       entry_count, has_review_items, is_active, imported_by, loop_end_trim_ms, reference_bpm)
    values ('${f.measureMapId}', '${f.pieceId}', '${f.voiceFileId}',
      'sibelius_plugin', '1-2', 2, false, true, '${userId}', 0, 120)
    on conflict (id) do update set audio_file_id = excluded.audio_file_id,
      entry_count = 2, is_active = true;
    insert into public.measure_time_map_entries
      (id, map_id, play_index, internal_measure, external_measure,
       occurrence, start_seconds, end_seconds, duration_seconds, needs_review)
    values
      ('${f.mapEntryIds[0]}', '${f.measureMapId}', 1, 1, '1', 1, 0, 1, 1, false),
      ('${f.mapEntryIds[1]}', '${f.measureMapId}', 2, 2, '2', 1, 1, 2, 1, false)
    on conflict (id) do update set start_seconds = excluded.start_seconds,
      end_seconds = excluded.end_seconds;
    insert into public.playback_sets
      (id, piece_id, ensemble_id, mode, name,
       synchronization_status, measure_map_id, idempotency_key, import_fingerprint, created_by)
    values ('${f.mixerSetId}', '${f.pieceId}', '${f.ensembleId}',
      'mixer_ready', 'Offline mixer set', 'duration_validated', '${f.measureMapId}',
      '93000000-0000-4000-8000-000000000007',
      '8294829482948294829482948294829482948294829482948294829482948294', '${userId}')
    on conflict (id) do update set synchronization_status = 'duration_validated',
      measure_map_id = excluded.measure_map_id;
    insert into public.playback_tracks
      (id, piece_id, ensemble_id, playback_set_id, piece_file_id,
       role, voice_group_id, duration_seconds, original_filename, position)
    values
      ('${f.voiceTrackId}', '${f.pieceId}', '${f.ensembleId}',
       '${f.mixerSetId}', '${f.voiceFileId}', 'voice', '${f.voiceGroupId}', 2,
       'voice.wav', 1),
      ('${f.accompanimentTrackId}', '${f.pieceId}', '${f.ensembleId}',
       '${f.mixerSetId}', '${f.accompanimentFileId}', 'accompaniment', null, 2,
       'accompaniment.wav', 2)
    on conflict (id) do update set duration_seconds = 2;
    update public.organization_memberships
    set role = 'member'
    where id = '${f.membershipId}'::uuid;
    update public.profiles
    set role = 'member'
    where membership_id = '${f.membershipId}'::uuid;
    commit;
  `);
}

function promoteFixtureUploader(databaseUrl) {
  const f = offlineMediaFixture;
  psql(databaseUrl, `
    update public.organization_memberships set role = 'admin'
    where id = '${f.membershipId}'::uuid;
    update public.profiles set role = 'admin'
    where membership_id = '${f.membershipId}'::uuid;
  `);
}

function downgradeFixtureMember(databaseUrl) {
  const f = offlineMediaFixture;
  psql(databaseUrl, `
    update public.organization_memberships set role = 'member'
    where id = '${f.membershipId}'::uuid;
    update public.profiles set role = 'member'
    where membership_id = '${f.membershipId}'::uuid;
  `);
}

function createWav({ durationSeconds = 2, frequency, sampleRate = 8_000 }) {
  const sampleCount = durationSeconds * sampleRate;
  const dataLength = sampleCount * 2;
  const buffer = Buffer.alloc(44 + dataLength);
  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + dataLength, 4);
  buffer.write("WAVEfmt ", 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(dataLength, 40);
  for (let index = 0; index < sampleCount; index += 1) {
    const fade = Math.min(1, index / 200, (sampleCount - index) / 200);
    const value = Math.round(
      Math.sin((2 * Math.PI * frequency * index) / sampleRate) * 7_000 * fade,
    );
    buffer.writeInt16LE(value, 44 + index * 2);
  }
  return buffer;
}

function psql(databaseUrl, sql) {
  execFileSync("psql", [databaseUrl, "-X", "-v", "ON_ERROR_STOP=1", "-c", sql], {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function sqlText(value) {
  return `'${String(value).replaceAll("'", "''")}'`;
}

function storagePath(fileId, filename, pieceId = offlineMediaFixture.pieceId) {
  return `${offlineMediaFixture.organizationId}/pieces/${pieceId}/files/${fileId}/${filename}`;
}

const concertMusicXml = `<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">
<score-partwise version="4.0">
  <work><work-title>Fixture interactive score</work-title></work>
  <part-list><score-part id="P1"><part-name>Voice</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
    </measure>
  </part>
</score-partwise>`;

function nextTraditionalGeneration(databaseUrl) {
  const f = offlineMediaFixture;
  const result = execFileSync(
    "psql",
    [
      databaseUrl,
      "-X",
      "-At",
      "-v",
      "ON_ERROR_STOP=1",
      "-c",
      `select coalesce(max((regexp_match(
        binding.object_name,
        '94000000-0000-4000-8000-([0-9]{12})-traditional-[ab]\\.wav$'
      ))[1]::bigint), 0) + 1
      from private.storage_object_bindings as binding
      where binding.resource_kind = 'piece_file'
        and binding.resource_id in (
          '${f.traditionalFileId}'::uuid,
          '${f.traditionalRevisionBFileId}'::uuid
        );`,
    ],
    { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  ).trim();
  const generation = Number.parseInt(result, 10);
  if (!Number.isSafeInteger(generation) || generation < 1) {
    throw new Error("offline_media_fixture_generation_invalid");
  }
  return generation;
}

function traditionalStoragePath(revision, generation) {
  const fileId = offlineMediaFixture.traditionalFileId;
  const generationDigits = generation.toString(10).padStart(12, "0");
  return storagePath(
    fileId,
    `94000000-0000-4000-8000-${generationDigits}-traditional-${revision}.wav`,
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--active") || process.argv.includes("--ready")) {
    const { DB_URL } = readLocalSupabaseStatus();
    const status = process.argv.includes("--active") ? "in_progress" : "ready";
    psql(DB_URL, `update public.pieces set status = '${status}'
      where id = '${offlineMediaFixture.pieceId}';`);
    process.exit(0);
  }
  if (process.argv.includes("--revision-b")) {
    await replaceTraditionalFixtureWithRevisionB();
    console.log("Offline protected-media fixture advanced to Revision B.");
    process.exit(0);
  }
  const fixture = await prepareOfflineMediaFixture();
  console.log(JSON.stringify({
    ensembleId: fixture.ensembleId,
    organizationId: fixture.organizationId,
    pieceId: fixture.pieceId,
    pieceSlug: fixture.pieceSlug,
    userId: fixture.userId,
  }, null, 2));
}

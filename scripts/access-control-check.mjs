import process from "node:process";
import { runLocalPsql } from "./local-database-check.mjs";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { disposableAuthStack } from "./lib/disposable-target.mjs";
import { offlineMediaFixture as fixture, prepareAccessFixtures } from "./offline-protected-media-fixture.mjs";

// No .env file, user-provided account, or configurable destination. The fixture
// and HTTP clients are pinned to the same disposable project.
const configured = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (configured && (!["127.0.0.1", "localhost"].includes(URL.parse(configured)?.hostname)
  || configured !== disposableAuthStack().status.API_URL)) {
  fail("Mutation-based access-control checks require a loopback disposable Supabase instance.");
}
const { status, accounts } = await prepareAccessFixtures();
const supabaseUrl = status.API_URL;
const publishableKey = status.PUBLISHABLE_KEY;
const { organizationId, ensembleId, pieceId: measureMapPieceId, accompanimentFileId: measureMapAudioFileId } = fixture;
const runId = randomUUID();
const forbiddenPieceSlug = `security-member-write-${runId}`;
const adminPieceSlug = `security-admin-write-${runId}`;
const memberUploadPath = `pieces/security-test/pdf/${runId}.pdf`;
const memberBrandingUploadPath =
  `organization/${organizationId}/security-${runId}.png`;
const results = [];
const cleanup = {
  measureMapIds: [],
  measureMapRestoreIds: [],
  pieceIds: [],
  rehearsalIds: [],
  storagePaths: [],
};

const anon = createSupabaseClient();
const member = createSupabaseClient();
const admin = createSupabaseClient();
const pending = createSupabaseClient();
const inactive = createSupabaseClient();
const guest = createSupabaseClient();

await signIn(member, fixture.privacyEmail, fixture.privacyPassword, "member");
await signIn(admin, accounts.admin.email, accounts.admin.password, "admin");
for (const [label, client] of Object.entries({ pending, inactive, guest })) {
  await signIn(client, accounts[label].email, accounts[label].password, label);
}

const {
  data: { user: memberUser },
  error: memberUserError,
} = await member.auth.getUser();

if (memberUserError || !memberUser) {
  fail("Could not load the member user after sign-in.");
}

async function canonicalMembership(client) {
  const {
    data: { user },
    error: userError,
  } = await client.auth.getUser();

  if (userError || !user) {
    return { data: null, error: userError ?? new Error("No authenticated user") };
  }

  return client
    .from("organization_memberships")
    .select("role, status, guest_access_expires_at")
    .eq("user_id", user.id)
    .maybeSingle();
}

await test("anonymous cannot read pieces through direct table access", async () => {
  const { data, error } = await anon.from("pieces").select("id").limit(1);

  return Boolean(error) || (data ?? []).length === 0;
});

await test("anonymous cannot derive choir access from memberships", async () => {
  const { data, error } = await anon
    .from("organization_memberships")
    .select("id")
    .limit(1);

  return Boolean(error) || (data ?? []).length === 0;
});

await test("member is not admin", async () => {
  const { data, error } = await canonicalMembership(member);

  if (error) {
    throw error;
  }

  return data?.status === "active" && data.role !== "admin" && data.role !== "owner";
});

await test("member is active", async () => {
  const { data, error } = await canonicalMembership(member);

  if (error) {
    throw error;
  }

  return data?.status === "active";
});

await test("active member can read own organization branding", async () => {
  const { data, error } = await member
    .from("organization_settings")
    .select("id, organization_name")
    .eq("id", organizationId)
    .maybeSingle();

  return !error && Boolean(data?.organization_name);
});

await test("member cannot promote themselves through set_member_role()", async () => {
  const { error } = await member.rpc("set_member_role", {
    target_user_id: memberUser.id,
    target_role: "admin",
    target_guest_can_view_sheet_music: false,
    target_guest_access_expires_at: null,
  });

  if (!error) {
    await admin.rpc("set_member_role", {
      target_user_id: memberUser.id,
      target_role: "member",
      target_guest_can_view_sheet_music: false,
      target_guest_access_expires_at: null,
    });
  }

  return Boolean(error);
});

await test("member cannot deactivate themselves through update_member_status()", async () => {
  const { error } = await member.rpc("update_member_status", {
    target_user_id: memberUser.id,
    target_status: "inactive",
    target_reason: "security regression test",
  });

  if (!error) {
    await admin.rpc("update_member_status", {
      target_user_id: memberUser.id,
      target_status: "active",
      target_reason: null,
    });
  }

  return Boolean(error);
});

await test("member cannot invoke administrative engagement RPCs", async () => {
  const { error } = await member.rpc("get_admin_engagement_overview", {
  });
  return Boolean(error);
});

await test("removed global privileged RPCs are unavailable", async () => {
  const [{ error: cleanupError }, { error: deletionError }] = await Promise.all([
    member.rpc("cleanup_user_resource_activity"),
    member.rpc("delete_user", { target_user_id: memberUser.id }),
  ]);
  return Boolean(cleanupError) && Boolean(deletionError);
});

await test("member cannot invoke measure-map import directly", async () => {
  const { error } = await member.rpc("import_measure_time_maps", {
    target_piece_id: memberUser.id,
    target_audio_file_ids: [memberUser.id],
    target_playback_order_string: null,
    target_entries: [
      {
        play_index: 1,
        internal_measure: 1,
        occurrence: 1,
        start_seconds: 0,
        end_seconds: 1,
        duration_seconds: 1,
      },
    ],
    target_loop_end_trim_ms: 100,
    target_reference_bpm: 120,
  });

  return Boolean(error);
});

await test("obsolete public RPCs are no longer exposed", async () => {
  const [{ error: pieceOpenError }, { error: singleImportError }] =
    await Promise.all([
      member.rpc("record_piece_open", { target_piece_id: memberUser.id }),
      member.rpc("import_measure_time_map", {
        target_piece_id: memberUser.id,
        target_audio_file_id: memberUser.id,
        target_playback_order_string: null,
        target_entries: [],
      }),
    ]);

  return Boolean(pieceOpenError) && Boolean(singleImportError);
});

await test("member sees only own profile through profiles table", async () => {
  const { data, error } = await member.from("profiles").select("id");

  if (error) {
    throw error;
  }

  const rows = data ?? [];

  return rows.length <= 1 && rows.every((row) => row.id === memberUser.id);
});

await test("member cannot change own role", async () => {
  const { data, error } = await member
    .from("profiles")
    .update({ role: "admin" })
    .eq("id", memberUser.id)
    .select("id, role");

  return Boolean(error) || (data ?? []).every((row) => row.role !== "admin");
});

await test("member cannot insert pieces", async () => {
  const { data, error } = await member
    .from("pieces")
    .insert({
      title: "Security member write test",
      slug: forbiddenPieceSlug,
      category: "Popular Songs",
      is_visible: false,
    })
    .select("id");

  if ((data ?? []).length > 0) {
    cleanup.pieceIds.push(...data.map((row) => row.id));
  }

  return Boolean(error) || (data ?? []).length === 0;
});

await test("member cannot upload choir storage objects", async () => {
  const { data, error } = await member.storage
    .from("choir-files")
    .upload(memberUploadPath, new Blob(["security-test"], { type: "application/pdf" }), {
      upsert: false,
    });

  if (data?.path) {
    cleanup.storagePaths.push(data.path);
  }

  return Boolean(error) || !data?.path;
});

await test("member cannot create signed URL for arbitrary choir path", async () => {
  const { data, error } = await member.storage
    .from("choir-files")
    .createSignedUrl(`pieces/security-test/pdf/${runId}-missing.pdf`, 60);

  return Boolean(error) || !data?.signedUrl;
});

await test("pending user is not active", async () => {
  const { data, error } = await canonicalMembership(pending);

  if (error) {
    throw error;
  }

  return data?.status !== "active";
});

await test("pending user cannot read pieces", async () => {
  const { data, error } = await pending.from("pieces").select("id").limit(1);

  return Boolean(error) || (data ?? []).length === 0;
});

await test("pending user cannot create signed URL for arbitrary choir path", async () => {
  const { data, error } = await pending.storage
    .from("choir-files")
    .createSignedUrl(`pieces/security-test/pdf/${runId}-pending.pdf`, 60);

  return Boolean(error) || !data?.signedUrl;
});

await test("inactive user is not active", async () => {
  const { data, error } = await canonicalMembership(inactive);

  if (error) {
    throw error;
  }

  return data?.status !== "active";
});

await test("inactive user cannot read pieces", async () => {
  const { data, error } = await inactive.from("pieces").select("id").limit(1);

  return Boolean(error) || (data ?? []).length === 0;
});

await test("inactive user cannot create signed URL for arbitrary choir path", async () => {
  const { data, error } = await inactive.storage
    .from("choir-files")
    .createSignedUrl(`pieces/security-test/pdf/${runId}-inactive.pdf`, 60);

  return Boolean(error) || !data?.signedUrl;
});

await test("guest is active guest but not active member", async () => {
  const { data, error } = await canonicalMembership(guest);

  if (error) {
    throw error;
  }

  return data?.status === "active" && data.role === "guest";
});

await test("guest can read published concerts", async () => {
  const { data, error } = await guest.from("projects").select("id").eq("is_published", true).limit(1);

  return !error && Array.isArray(data);
});

await test("guest cannot read practice assignments", async () => {
  const { data, error } = await guest.from("practice_assignments").select("id").limit(1);

  return Boolean(error) || (data ?? []).length === 0;
});

await test("guest cannot create signed URL for arbitrary choir path", async () => {
  const { data, error } = await guest.storage
    .from("choir-files")
    .createSignedUrl(`pieces/security-test/audio/${runId}-guest.mp3`, 60);

  return Boolean(error) || !data?.signedUrl;
});

await test("admin is admin", async () => {
  const { data, error } = await canonicalMembership(admin);

  if (error) {
    throw error;
  }

  return data?.status === "active" && (data.role === "admin" || data.role === "owner");
});

await test("member cannot update organization branding", async () => {
  const { data, error } = await member
    .from("organization_settings")
    .update({ organization_name: "Forbidden member update" })
    .eq("id", "00000000-0000-0000-0000-000000000001")
    .select("id");

  return Boolean(error) || (data ?? []).length === 0;
});

await test("member cannot upload organization branding", async () => {
  const { data, error } = await member.storage
    .from("organization-branding")
    .upload(
      memberBrandingUploadPath,
      new Blob(["security-test"], { type: "image/png" }),
      { upsert: false },
    );

  if (data?.path) {
    await admin.storage.from("organization-branding").remove([data.path]);
  }

  return Boolean(error) || !data?.path;
});

let hiddenRehearsalPieceId = null;
let hiddenRehearsalPracticeSectionId = null;
let hiddenAssignmentId = null;

await test("hidden rehearsal children and hidden-piece assignments stay inaccessible", async () => {
  const { data: visiblePiece, error: visiblePieceError } = await admin
    .from("pieces")
    .insert({
      title: "Security hidden rehearsal test",
      slug: `security-hidden-rehearsal-${runId}`,
      category: "Popular Songs",
      is_visible: true,
    })
    .select("id")
    .single();

  if (visiblePieceError || !visiblePiece) {
    throw visiblePieceError ?? new Error("Could not create the visible test piece.");
  }

  cleanup.pieceIds.push(visiblePiece.id);

  const { error: visibleEnsemblePieceError } = await admin.rpc(
    "associate_piece_with_ensemble",
    {
      target_ensemble_id: ensembleId,
      target_piece_id: visiblePiece.id,
    });
  if (visibleEnsemblePieceError) throw visibleEnsemblePieceError;

  const { data: rehearsal, error: rehearsalError } = await admin
    .from("rehearsals")
    .insert({
      ensemble_id: ensembleId,
      starts_at: new Date().toISOString(),
      member_hidden_at: new Date().toISOString(),
    })
    .select("id")
    .single();

  if (rehearsalError || !rehearsal) {
    throw rehearsalError ?? new Error("Could not create the hidden rehearsal.");
  }

  cleanup.rehearsalIds.push(rehearsal.id);

  const { data: rehearsalPiece, error: rehearsalPieceError } = await admin
    .from("rehearsal_pieces")
    .insert({
      rehearsal_id: rehearsal.id,
      piece_id: visiblePiece.id,
    })
    .select("id")
    .single();

  if (rehearsalPieceError || !rehearsalPiece) {
    throw rehearsalPieceError ?? new Error("Could not create the rehearsal piece.");
  }

  hiddenRehearsalPieceId = rehearsalPiece.id;

  const { data: practiceSection, error: practiceSectionError } = await admin
    .from("practice_sections")
    .insert({
      piece_id: visiblePiece.id,
      source_ensemble_id: ensembleId,
      source_rehearsal_id: rehearsal.id,
      title: "Security section",
      is_active: true,
    })
    .select("id")
    .single();

  if (practiceSectionError || !practiceSection) {
    throw practiceSectionError ?? new Error("Could not create the practice section.");
  }

  hiddenRehearsalPracticeSectionId = randomUUID();
  const { error: rehearsalSectionError } = await admin
    .from("rehearsal_practice_sections")
    .insert({
      id: hiddenRehearsalPracticeSectionId,
      ensemble_id: ensembleId,
      rehearsal_id: rehearsal.id,
      practice_section_id: practiceSection.id,
    });

  if (rehearsalSectionError) {
    throw rehearsalSectionError;
  }

  const { data: hiddenPiece, error: hiddenPieceError } = await admin
    .from("pieces")
    .insert({
      title: "Security hidden assignment test",
      slug: `security-hidden-assignment-${runId}`,
      category: "Popular Songs",
      is_visible: false,
    })
    .select("id")
    .single();

  if (hiddenPieceError || !hiddenPiece) {
    throw hiddenPieceError ?? new Error("Could not create the hidden test piece.");
  }

  cleanup.pieceIds.push(hiddenPiece.id);

  const { error: hiddenEnsemblePieceError } = await admin.rpc(
    "associate_piece_with_ensemble",
    {
      target_ensemble_id: ensembleId,
      target_piece_id: hiddenPiece.id,
    });
  if (hiddenEnsemblePieceError) throw hiddenEnsemblePieceError;

  const { data: assignmentId, error: assignmentError } = await admin.rpc(
    "save_practice_assignment_with_audience",
    {
      target_audience_scope: "all",
      target_description: null,
      target_due_at: null,
      target_ensemble_id: ensembleId,
      target_id: null,
      target_is_active: true,
      target_piece_id: hiddenPiece.id,
      target_rehearsal_id: null,
      target_title: "Security hidden assignment",
      target_voice_group_ids: [],
    },
  );

  if (assignmentError || !assignmentId) {
    throw assignmentError ?? new Error("Could not create the hidden assignment.");
  }

  hiddenAssignmentId = assignmentId;

  const [rehearsalPieces, rehearsalSections, assignments, completion] = await Promise.all([
    member.from("rehearsal_pieces").select("id").eq("id", hiddenRehearsalPieceId),
    member
      .from("rehearsal_practice_sections")
      .select("id")
      .eq("id", hiddenRehearsalPracticeSectionId),
    member.from("practice_assignments").select("id").eq("id", hiddenAssignmentId),
    member.rpc("complete_practice_assignment", {
      target_assignment_id: hiddenAssignmentId,
    }),
  ]);

  return (
    !rehearsalPieces.error &&
    (rehearsalPieces.data ?? []).length === 0 &&
    !rehearsalSections.error &&
    (rehearsalSections.data ?? []).length === 0 &&
    !assignments.error &&
    (assignments.data ?? []).length === 0 &&
    Boolean(completion.error)
  );
});

await test("measure-map imports validate first and serialize concurrent writes", async () => {
  let piece;
  let audioFile;
  let existingMeasureMaps = [];
  if (measureMapPieceId && measureMapAudioFileId) {
    piece = { id: measureMapPieceId };
    audioFile = { id: measureMapAudioFileId };
    const { data, error } = await admin
      .from("measure_time_maps")
      .select("id, is_active")
      .eq("piece_id", piece.id)
      .eq("audio_file_id", audioFile.id);
    if (error) throw error;
    existingMeasureMaps = data ?? [];
  } else {
    const { data, error } = await admin
      .from("pieces")
      .insert({
        title: "Security measure map test",
        slug: `security-measure-map-${runId}`,
        category: "Popular Songs",
        is_visible: false,
      })
      .select("id")
      .single();
    if (error || !data) {
      throw error ?? new Error("Could not create the measure-map test piece.");
    }
    piece = data;
    cleanup.pieceIds.push(piece.id);

    const result = await admin
      .from("piece_files")
      .insert({
        piece_id: piece.id,
        file_type: "audio",
        title: "Security audio",
        storage_path: `pieces/security-test/audio/${runId}.mp3`,
      })
      .select("id")
      .single();
    if (result.error || !result.data) {
      throw result.error ?? new Error("Could not create the measure-map audio row.");
    }
    audioFile = result.data;
  }

  const importArgs = {
    target_piece_id: piece.id,
    target_audio_file_ids: [audioFile.id],
    target_playback_order_string: "1",
    target_entries: [
      {
        play_index: 1,
        internal_measure: 1,
        occurrence: 1,
        start_seconds: 0,
        end_seconds: 1,
        duration_seconds: 1,
        needs_review: false,
      },
    ],
    target_loop_end_trim_ms: 100,
    target_reference_bpm: 120,
  };
  const [firstImport, secondImport] = await Promise.all([
    admin.rpc("import_measure_time_maps", importArgs),
    admin.rpc("import_measure_time_maps", importArgs),
  ]);

  if (firstImport.error || secondImport.error) {
    throw firstImport.error ?? secondImport.error;
  }

  const { error: invalidError } = await admin.rpc("import_measure_time_maps", {
    ...importArgs,
    target_entries: [
      {
        ...importArgs.target_entries[0],
        start_seconds: -1,
      },
    ],
  });
  const { data: activeMaps, error: activeMapsError } = await admin
    .from("measure_time_maps")
    .select("id")
    .eq("piece_id", piece.id)
    .eq("audio_file_id", audioFile.id)
    .eq("is_active", true);

  if (measureMapPieceId && measureMapAudioFileId) {
    const { data: allMaps, error: allMapsError } = await admin
      .from("measure_time_maps")
      .select("id")
      .eq("piece_id", piece.id)
      .eq("audio_file_id", audioFile.id);
    if (allMapsError) throw allMapsError;
    const existingIds = new Set(existingMeasureMaps.map((map) => map.id));
    cleanup.measureMapIds.push(
      ...(allMaps ?? []).map((map) => map.id).filter((id) => !existingIds.has(id)),
    );
    cleanup.measureMapRestoreIds.push(
      ...existingMeasureMaps.filter((map) => map.is_active).map((map) => map.id),
    );
  }

  return Boolean(invalidError) && !activeMapsError && (activeMaps ?? []).length === 1;
});

await test("admin can manage a test piece", async () => {
  const { data: inserted, error: insertError } = await admin
    .from("pieces")
    .insert({
      title: "Security admin write test",
      slug: adminPieceSlug,
      category: "Popular Songs",
      is_visible: false,
    })
    .select("id")
    .single();

  if (insertError || !inserted) {
    throw insertError ?? new Error("No test piece was inserted.");
  }

  cleanup.pieceIds.push(inserted.id);

  const { error: deleteError } = await admin
    .from("pieces")
    .delete()
    .eq("id", inserted.id);

  if (!deleteError) {
    cleanup.pieceIds = cleanup.pieceIds.filter((id) => id !== inserted.id);
  }

  return !deleteError;
});

await cleanupAfterTests();
printResults();

function createSupabaseClient() {
  return createClient(supabaseUrl, publishableKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

async function signIn(client, email, password, label) {
  const { error } = await client.auth.signInWithPassword({ email, password });

  if (error) {
    fail(`Could not sign in ${label} user: ${error.message}`);
  }
}

async function test(name, assertion) {
  try {
    const passed = await assertion();
    results.push({ name, passed, message: passed ? "" : "assertion returned false" });
  } catch (error) {
    results.push({
      name,
      passed: false,
      message: error instanceof Error
        ? error.message
        : typeof error === "object" && error !== null
          ? JSON.stringify(error)
          : String(error),
    });
  }
}

async function cleanupAfterTests() {
  if (cleanup.measureMapIds.length > 0) {
    const { error } = await admin
      .from("measure_time_maps")
      .delete()
      .in("id", cleanup.measureMapIds);
    if (error) throw error;
  }

  if (cleanup.measureMapRestoreIds.length > 0) {
    const { error } = await admin
      .from("measure_time_maps")
      .update({ is_active: true })
      .in("id", cleanup.measureMapRestoreIds);
    if (error) throw error;
  }

  if (cleanup.rehearsalIds.length > 0) {
    const { error } = await admin.from("rehearsals").delete().in("id", cleanup.rehearsalIds);
    if (error) throw error;
  }

  if (cleanup.pieceIds.length > 0) {
    // Associations are intentionally protected from direct client deletion.
    // Tear down the fixture graph in FK order on the same disposable stack.
    const { container } = disposableAuthStack();
    if (!cleanup.pieceIds.every((id) => /^[0-9a-f-]{36}$/u.test(id))) throw new Error("Invalid fixture ID");
    const rows = cleanup.pieceIds.map((id) => `'${id}'::uuid`).join(",");
    runLocalPsql(`begin;
      create temporary table test_pieces on commit drop as
        select id from public.pieces where id in (${rows}) and slug like 'security-%-${runId}';
      delete from public.practice_assignments where piece_id in (select id from test_pieces);
      delete from public.ensemble_pieces where piece_id in (select id from test_pieces);
      delete from public.pieces where id in (select id from test_pieces);
      do $$ begin
        if exists (select from public.pieces where id in (${rows})) then
          raise exception 'Fixture piece survived cleanup';
        end if;
      end $$;
      commit;`, container);
  }

  if (cleanup.storagePaths.length > 0) {
    const { error } = await admin.storage.from("choir-files").remove(cleanup.storagePaths);
    if (error) throw error;
  }
}

function printResults() {
  for (const result of results) {
    const status = result.passed ? "PASS" : "FAIL";
    const suffix = result.message ? ` - ${result.message}` : "";
    console.log(`${status} ${result.name}${suffix}`);
  }

  const failureCount = results.filter((result) => !result.passed).length;
  console.log(`${results.length - failureCount}/${results.length} access-control checks passed.`);

  if (failureCount > 0) {
    process.exit(1);
  }
}

function fail(message) {
  console.error(message);
  process.exit(1);
}

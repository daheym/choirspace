import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { validateInstallation } from "../lib/installation-config.mjs";
import { createDisposableDatabase } from "./lib/disposable-database.mjs";
import { disposableAuthStack } from "./lib/disposable-target.mjs";
import { provisionFirstOwner, ownerInput } from "./lib/first-owner.mjs";
import { operatorDatabase, verifyInstall } from "./lib/operator-database.mjs";

// No developer URL, account or database may be supplied to this test.
const db = createDisposableDatabase("setup", 28962);
let sql;
let step;
function check(name) {
  step = name;
  console.log("INSTALLATION_CHECK|START|" + step);
}
try {
  check("fresh project and migration");
  db.start();
  db.migrate();
  db.startAuth();
  Object.assign(process.env, db.env);
  const { status } = disposableAuthStack();
  Object.assign(process.env, {
    NEXT_PUBLIC_SITE_URL: "http://localhost:3000",
    EXPECTED_SUPABASE_PROJECT_REF: "local",
    NEXT_PUBLIC_SUPABASE_URL: status.API_URL, SUPABASE_URL: status.API_URL,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: status.PUBLISHABLE_KEY,
    SUPABASE_SERVICE_ROLE_KEY: status.SERVICE_ROLE_KEY,
    CALENDAR_SUBSCRIPTION_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
  });
  const config = validateInstallation(process.env);
  sql = operatorDatabase(config);
  const authClient = createClient(config.url, status.SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { auth } = authClient;
  const input = ownerInput(["--email", "owner@example.invalid", "--name", "Example Director"], config);
  const setup = (options = input, gateway) => provisionFirstOwner(sql, config, options, gateway);
  const unexpected = () => { throw new Error("Unexpected gateway operation"); };
  const noAuth = { create: unexpected, deliver: unexpected };
  await verifyInstall(sql, { empty: true });
  check("reject a missing application table even with all migration receipts");
  await assert.rejects(sql.begin(async (tx) => {
    await tx`alter table public.practice_assignment_completions rename to misplaced_completions`;
    await verifyInstall(tx);
    throw new Error("Unexpected acceptance of an incomplete schema");
  }), /Missing application tables/u);
  check("refuse missing history and user-editable metadata");
  await assert.rejects(sql.begin(async (tx) => {
    await tx`delete from supabase_migrations.schema_migrations`;
    await verifyInstall(tx);
    throw new Error("Unexpected acceptance");
  }), /Migration history differs/u);
  await assert.rejects(sql.begin(async (tx) => {
    await tx`insert into auth.users(id, email, email_confirmed_at, raw_user_meta_data)
      values (gen_random_uuid(), ${input.email}, now(), '{"choirspace_initial_owner":true}')`;
    await provisionFirstOwner({ begin: (f) => f(tx) }, config, input, noAuth);
    throw new Error("Unexpected adoption");
  }), /cannot be adopted/u);
  await verifyInstall(sql, { empty: true });
  check("reject drift in authenticated RPC grants and Storage policies");
  await assert.rejects(sql.begin(async (tx) => {
    await tx`revoke execute on function public.current_user_has_password() from authenticated`;
    await verifyInstall(tx);
    throw new Error("Unexpected inventory acceptance");
  }), /reviewed allowlist/u);
  await assert.rejects(sql.begin(async (tx) => {
    await tx`create function public.unreviewed_test() returns boolean language sql
        security definer set search_path = '' as 'select true'`;
    await tx`grant execute on function public.unreviewed_test() to authenticated`;
    await verifyInstall(tx);
    throw new Error("Unexpected inventory acceptance");
  }), /reviewed allowlist/u);
  check("reject drift in Storage policies");
  await assert.rejects(sql.begin(async (tx) => {
    await tx`create policy "unreviewed" on storage.objects for select to authenticated using (false)`;
    await verifyInstall(tx);
    throw new Error("Unexpected Storage acceptance");
  }), /policies/u);
  check("interruption after Auth creation");
  let userId;
  await assert.rejects(setup(input, {
    async create(email) {
      const { error, data } = await auth.admin.createUser({ email, email_confirm: true,
        app_metadata: { password_setup_completed: false, choirspace_initial_owner: true } });
      assert.ok(!error && data.user);
      userId = data.user.id;
      throw new Error("Simulated interruption");
    },
    deliver: unexpected,
  }), /Simulated interruption/u);
  await assert.rejects(setup({ ...input, email: "someone@example.invalid" }, noAuth), /cannot be adopted/u);
  check("retry, delivery failure, no duplicate send");
  await assert.rejects(setup(input, {
    create: unexpected,
    deliver() { throw new Error("Simulated failure"); },
  }), /Owner setup is pending/u);
  assert.equal(await setup(input, noAuth), "pending");
  const [owner] = await sql`select m.user_id,m.role,m.status,m.account_setup_status,p.role as profile
      from public.organization_memberships m join public.profiles p on p.membership_id=m.id`;
  assert.ok(owner.user_id === userId && owner.role === "owner" && owner.status === "active"
    && owner.account_setup_status === "setup_required" && owner.profile === "admin");
  check("explicit recovery delivery to local mail capture");
  assert.equal(await setup({ ...input, resend: true }), "resent");
  const mail = await fetch("http://127.0.0.1:" + (db.port + 2) + "/api/v1/messages");
  const { messages } = await mail.json();
  assert.ok(messages?.length === 1 && messages[0].To[0].Address === input.email);
  check("activation and refusal to promote another or demote the last owner");
  const password = "Aa9!" + randomBytes(32).toString("base64url");
  const { error } = await auth.admin.updateUserById(userId, {
    password,
  });
  assert.ok(!error);
  assert.equal(db.sql("select count(*) from public.organization_memberships where role='owner' and account_setup_status='ready';"), "1");
  await assert.rejects(setup(input, noAuth), /already exists/u);
  await assert.rejects(setup({ ...input, email: "member@example.invalid" }, noAuth), /already exists/u);
  await assert.rejects(sql.begin(async (tx) => {
    await tx`update public.organization_memberships set role='member' where user_id=${userId}`;
    await tx`set constraints all immediate`;
    throw new Error("Unexpected demotion");
  }), /retain an active owner/u);
  await assert.rejects(verifyInstall(sql, { empty: true }), /already contains/u);
  await verifyInstall(sql);
  check("owner session and ensemble through the Data API");
  const client = () => createClient(config.url, status.PUBLISHABLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const director = client();
  const singer = client();
  const session = await director.auth.signInWithPassword({ email: input.email, password });
  assert.ok(!session.error && session.data.user.id === userId);
  const rpc = async (caller, name, args) => {
    const { error, data } = await caller.rpc(name, args);
    if (error) throw new Error(name, { cause: error });
    return data;
  };
  const ensemble = crypto.randomUUID();
  await rpc(director, "create_ensemble", {
    target_ensemble_id: ensemble, target_name: "Community Voices",
  });
  const group = await rpc(director, "create_ensemble_voice_group", {
    target_ensemble_id: ensemble, target_name: "Alto",
  });
  const email = "singer@example.invalid";
  const invitation = crypto.randomUUID();
  const invite = await auth.admin.inviteUserByEmail(email);
  assert.ok(!invite.error && invite.data.user.id);
  const authId = invite.data.user.id;
  check("invitation and deferred singleton lock via PostgREST with signup closed");
  const args = { target_invitation_id: invitation, target_auth_user_id: authId };
  await rpc(director, "create_ensemble_aware_organization_invitation", {
    target_invitation_id: invitation,
    target_email_normalized: email, target_display_name: "Singer",
    target_role: "member", target_onboarding_method: "admin_invite",
    target_ensemble_assignments: [{ ensemble_id: ensemble, voice_group_id: group }],
    target_guest_can_view_sheet_music: false, target_guest_access_expires_at: null,
    target_expires_at: new Date(Date.now() + 3600000).toISOString(),
  });
  const linked = await authClient.from("choir_invitations")
    .update({ auth_user_id: authId, delivery_kind: "invite" }).eq("id", invitation).select("id").single();
  assert.ok(!linked.error && linked.data.id === invitation);
  const [record] = await rpc(director, "ensure_ensemble_onboarding_membership", {
    ...args, target_email_normalized: email, target_display_name: "Singer",
    target_onboarding_method: "admin_invite", target_allow_existing: false,
  });
  assert.equal(record.membership_status, "pending");
  await rpc(director, "apply_ensemble_onboarding_membership_state", {
    ...args, target_transition: "invited", target_display_name: "Singer",
  });
  const delivery = await authClient.from("choir_invitations")
    .update({ delivery_status: "sent", last_sent_at: new Date().toISOString(),
      requires_password_setup: true }).eq("id", invitation).select("id").single();
  assert.ok(!delivery.error);
  check("recipient accepts, receives assigned voice group, cannot self-promote");
  const inbox = "http://127.0.0.1:" + (db.port + 2) + "/api/v1/";
  const delivered = await (await fetch(inbox + "messages")).json();
  const message = delivered.messages.find(item => item.To[0].Address === email);
  assert.ok(message, "Missing local invitation");
  const { HTML } = await (await fetch(inbox + "message/" + encodeURIComponent(message.ID))).json();
  const hash = HTML.match(/#token_hash=([a-zA-Z0-9_-]+)&(?:amp;)?type=invite/u)?.[1];
  assert.ok(hash, "Missing invitation fragment in local mail");
  const accepted = await singer.auth.verifyOtp({ type: "invite", token_hash: hash });
  assert.ok(!accepted.error && accepted.data.user.id === authId);
  await rpc(singer, "accept_member_invitation", { target_invitation_id: invitation });
  const chosen = await singer.auth.updateUser({ password: "Aa8!" + randomBytes(32).toString("base64url") });
  assert.ok(!chosen.error);
  const [verified] = await sql`select count(*)=1 as ok from public.organization_memberships m
      join public.ensemble_memberships em on em.organization_membership_id=m.id
      where m.user_id=${authId} and m.role='member' and m.status='active'
        and m.account_setup_status='ready' and em.ensemble_id=${ensemble} and em.voice_group_id=${group}`;
  assert.ok(verified.ok);
  const denied = await singer.rpc("update_member_ensemble_participation", {
    target_membership_id: record.membership_id, target_role: "admin",
    target_ensemble_assignments: [{ ensemble_id: ensemble, voice_group_id: group }],
  });
  assert.ok(denied.error);
  assert.equal(db.sql("select count(*) from public.organization_memberships where role='member';"), "1");
  console.log("INSTALLATION_CHECK|PASS");
} catch (error) {
  // Avoid logging Auth responses, database parameters or raw mail on failure.
  console.error("Installation regression failed during " + step + " (" + (error?.code ?? "check") + ").");
  process.exitCode = 1;
} finally {
  await sql?.end({ timeout: 2 });
  db.stop();
}

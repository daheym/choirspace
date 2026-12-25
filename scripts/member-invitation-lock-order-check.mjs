// Check the deployed lock order, then race two real callers in an isolated
// copy. Never seed the database whose catalog is being verified.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { setTimeout as pause } from "node:timers/promises";
import postgres from "postgres";
import { disposableDatabase } from "./lib/disposable-target.mjs";

const migration = readFileSync("supabase/migrations/20261223084618_choirspace.sql", "utf8");
function body(signature) {
  const match = migration.indexOf(`FUNCTION ${signature}(`);
  assert.notEqual(match, -1, signature);
  return migration.slice(match, migration.indexOf("$function$;", match));
}
function ordered(signature, first, second) {
  const text = body(signature);
  assert.ok(text.includes(first) && text.indexOf(first) < text.indexOf(second), signature);
}
ordered("private.lock_member_invitations", "pg_advisory_xact_lock_shared", "pg_advisory_xact_lock(");
ordered("private.lock_account_invitations", "pg_advisory_xact_lock(", "private.lock_member_invitations()");
ordered("private.control_plane_actor", "private.lock_member_invitations()", "for update");
ordered("public.accept_member_invitation", "private.lock_member_invitation_for_invitation", "for update");
ordered("public.cancel_member_invitation", "private.control_plane_actor", "for update");
ordered("public.request_account_deletion", "private.lock_account_invitations()", "for update");
assert.doesNotMatch(migration, /grant execute on function private\.lock_(?:account|member)_invitations\(\) to (?:public|authenticated|anon|service_role)/iu);
console.log("INVITATION_LOCKS|PASS|lock_order_and_privileges");

if (process.argv.includes("--sql")) {
  const { container } = disposableDatabase();
  const name = `choirspace_locks_${randomBytes(8).toString("hex")}`;
  const port = execFileSync("docker", ["port", container, "5432/tcp"], { encoding: "utf8" })
    .match(/:(\d+)$/mu)?.[1];
  assert.ok(port);
  const docker = (args, input) => execFileSync("docker", ["exec", "-i", container, ...args],
    { input, maxBuffer: 512 * 1024 * 1024, windowsHide: true });
  const psql = (input) => docker(["psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1",
    "-U", "supabase_admin", "-d", name], input).toString("utf8").trim();
  const fixture = readFileSync("supabase/tests/admin_invite_continuation_harness.sql", "utf8");
  const start = fixture.indexOf("insert into public.ensembles");
  const end = fixture.indexOf("-- The exact lookup");
  assert.ok(start > 0 && end > start);
  const seed = fixture.slice(start, end)
    .replace("id, email, raw_app_meta_data", "id, email, encrypted_password, raw_app_meta_data")
    .replace("select id, email,", "select id, email, 'non-login-test-hash',");
  const owner = "0aa10000-0000-4000-8000-000000000001";
  const member = (n) => `0aa10000-0000-4000-8000-00000000000${n}`;
  const invitation = (n) => `0aa30000-0000-4000-8000-00000000000${n}`;
  const db = postgres({
    host: "127.0.0.1", port: Number(port), database: name, username: "postgres",
    password: "postgres", max: 3, ssl: false, connect_timeout: 5, onnotice() {},
  });
  async function act(tx, id) {
    const email = psql(`select email from auth.users where id='${id}'`);
    await tx`select set_config('request.jwt.claims', ${JSON.stringify({ sub: id, role: "authenticated", email })}, true)`;
    await tx`set local role authenticated`;
    await tx`set local statement_timeout = '10s'`;
  }

  // The winner already holds its locks. Wait for a proven blocked session
  // before committing, then require the loser to recheck the committed state.
  async function race(winner, contender, acceptedCodes) {
    let second;
    try {
      await db.begin(async (first) => {
        const [{ pid }] = await first`select pg_backend_pid() as pid`;
        await winner(first);
        let done = false;
        second = db.begin(contender).then(() => "ok", (error) => {
          assert.ok(acceptedCodes.includes(error.code), `${error.code}: ${error.message}`);
          return error.code;
        }).finally(() => { done = true; });
        second.catch(() => {});
        for (let i = 0; i < 100; i++) {
          const [{ blocked }] = await db`select exists(
            select from pg_stat_activity where datname = current_database()
              and ${pid} = any(pg_blocking_pids(pid)) and wait_event_type='Lock'
          ) as blocked`;
          if (blocked) return;
          if (done) assert.fail(`Unexpected unblocked result ${await second}`);
          await pause(40);
        }
        assert.fail("Contending session never waited for a lock");
      });
      assert.ok(acceptedCodes.includes(await second));
    } finally {
      await second?.catch(() => {});
    }
  }

  const accept = (n) => async (tx) => {
    await act(tx, member(n));
    await tx`select * from public.accept_member_invitation(${invitation(n)})`;
  };
  const cancel = (n) => async (tx) => {
    await act(tx, owner);
    await tx`select public.cancel_member_invitation(${invitation(n)})`;
  };
  const remove = (n) => async (tx) => {
    await act(tx, member(n));
    const [result] = await tx`select * from public.request_account_deletion()`;
    assert.equal(result.outcome, "account_deletion_requested");
  };

  docker(["createdb", "-U", "postgres", "-T", "template0", name]);
  try {
    psql(docker(["pg_dump", "-U", "postgres", "-d", "postgres", "--no-comments", "--no-publications",
      "--no-subscriptions", "--exclude-extension=pg_cron", "--exclude-schema=cron"]));
    psql(`begin;\n${seed}\ncommit;`);
    await race(accept(3), cancel(3), ["P0002"]);
    assert.equal(psql(`select accepted_at is not null and cancelled_at is null
      from public.choir_invitations where id='${invitation(3)}'`), "t");
    await race(cancel(4), accept(4), ["P0002", "22023"]);
    assert.equal(psql(`select accepted_at is null and cancelled_at is not null
      from public.choir_invitations where id='${invitation(4)}'`), "t");
    assert.equal(psql(`select count(*) from public.organization_memberships where user_id='${member(4)}'`), "0");
    // Ordinary cancellations retain a short audit window before redaction.
    psql(`update public.choir_invitations set cancelled_at=now()-interval '31 days'
      where id='${invitation(4)}'; select private.redact_cancelled_invitation_pii();`);
    assert.equal(psql(`select pii_redacted_at is not null from public.choir_invitations where id='${invitation(4)}'`), "t");
    await race(accept(3), remove(3), ["ok"]);
    assert.equal(psql(`select count(*) from public.organization_memberships where user_id='${member(3)}'`), "0");
    assert.equal(psql(`select pii_redacted_at is not null from public.choir_invitations where id='${invitation(3)}'`), "t");
    await race(remove(6), accept(6), ["P0002", "22023"]);
    assert.equal(psql(`select count(*) from public.organization_memberships where user_id='${member(6)}'`), "0");
    assert.equal(psql(`select count(*) from private.auth_identity_evaluation_queue
      where user_id in ('${member(3)}','${member(6)}')`), "2");
    console.log("INVITATION_LOCKS|PASS|accept_cancel_replay_delete_redaction_and_queue");
  } finally {
    await db.end({ timeout: 1 });
    docker(["dropdb", "-U", "supabase_admin", name]);
  }
}

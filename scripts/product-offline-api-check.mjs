import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { build } from "esbuild";
import { createDisposableDatabase } from "./lib/disposable-database.mjs";
import { disposableAuthStack } from "./lib/disposable-target.mjs";
import { assignmentCompletions } from "../lib/practice/completions.ts";

// Use the actual snapshot query against PostgREST with an ordinary member JWT.
// The only stub removes the Next.js server-only import guard in this Node test.
const bundle = await build({
  entryPoints: ["lib/pwa-offline-data.ts"],
  bundle: true, platform: "node", format: "esm", write: false,
  plugins: [{
    name: "server-only",
    setup(context) {
      context.onResolve({ filter: /^server-only$/ }, () => ({ path: "server-only", namespace: "guard" }));
      context.onLoad({ filter: /.*/, namespace: "guard" }, () => ({ contents: "" }));
    },
  }],
});
const { loadOfflineSnapshot } = await import(
  "data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].text).toString("base64")
);
const db = createDisposableDatabase("selection-api", 28962);
const email = "selection@example.invalid";
const password = "Local!" + randomBytes(24).toString("base64url") + "4";
const membershipId = randomUUID();
const [first, second, unrelated] = Array.from({ length: 3 }, () => randomUUID());
try {
  db.start();
  db.migrate();
  db.seedRepertoire();
  db.startAuth();
  Object.assign(process.env, db.env);
  const { status } = disposableAuthStack();
  const auth = { autoRefreshToken: false, persistSession: false };
  const service = createClient(status.API_URL, status.SERVICE_ROLE_KEY, { auth });
  const result = await service.auth.admin.createUser({ email, password, email_confirm: true });
  assert.ifError(result.error);
  const userId = result.data.user.id;
  const choirContext = { role: "member", userId, membershipId,
    organizationId: "00000000-0000-0000-0000-000000000001" };
  db.sql(`
    insert into public.organization_memberships
      (id,user_id,email_normalized,display_name,role,status,onboarding_method,account_setup_status,approved_at)
      values ('${membershipId}','${userId}','${email}','Selection','member','active','admin_created','ready',now());
    insert into public.ensembles(id,name,status) values
      ('${first}','First','active'), ('${second}','Second','active'), ('${unrelated}','Unrelated','active');
    insert into public.ensemble_memberships(organization_membership_id,ensemble_id)
      values ('${membershipId}','${first}'), ('${membershipId}','${second}');
    insert into public.pieces(title,slug,status,is_visible,sort_order)
      select 'Selection '||n, 'selection-'||n, 'in_progress', n <> 104, n from generate_series(1,105) n;
    insert into public.ensemble_pieces(ensemble_id,piece_id,status,sort_order)
      select case when sort_order = 105 then '${unrelated}'::uuid else '${first}'::uuid end,
        id, case when sort_order = 103 then 'archived' else 'active' end, sort_order
      from public.pieces where slug like 'selection-%';
    insert into public.ensemble_pieces(ensemble_id,piece_id,status,sort_order)
      select '${second}',id,'active',1 from public.pieces where slug = 'selection-1';
    update public.pieces set status = 'ready' where slug = 'selection-102';
    with tasks as (
      insert into public.practice_assignments(ensemble_id,title,audience_scope,is_active)
      select '${first}', 'Task '||n, 'all', true from generate_series(1,501) n returning id
    )
    insert into public.practice_assignment_completions(user_id,resource_id,completed_at)
      select '${userId}',id,now() from tasks;
  `);
  const pages = [];
  const supabase = createClient(status.API_URL, status.PUBLISHABLE_KEY, { auth, global: {
    fetch: async (url, init) => {
      const query = new URL(url);
      if (query.pathname.endsWith("/ensemble_pieces")) pages.push(query.searchParams.get("id"));
      return fetch(url, init);
    },
  } });
  assert.ifError((await supabase.auth.signInWithPassword({ email, password })).error);
  const snapshot = await loadOfflineSnapshot({ supabase, choirContext });
  assert.equal(pages.length, 2);
  assert.equal(pages[0], null);
  assert.match(pages[1], /^gt[.]/u);
  const selected = snapshot.data.pieces;
  assert.equal(selected.length, 101);
  assert.deepEqual(selected.find(piece => piece.title === "Selection 1").ensembleIds.sort(), [first, second].sort());
  assert.ok(selected.every(piece => Number(piece.title.split(" ")[1]) <= 101));
  assert.equal((await assignmentCompletions(supabase, first, userId)).data.length, 501);
  assert.equal((await assignmentCompletions(supabase, second, userId)).data.length, 0);
  console.log("PASS member API selection across pages, ensemble expansion, visibility and 501 durable marks");
} finally {
  db.stop();
}

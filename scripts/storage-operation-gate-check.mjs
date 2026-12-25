import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { disposableAuthStack } from "./lib/disposable-target.mjs";
import { runLocalPsql } from "./local-database-check.mjs";
import { createHmac, randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import {
  offlineMediaFixture,
  prepareOfflineMediaFixture,
} from "./offline-protected-media-fixture.mjs";

import { policySql } from "./lib/schema-contract.mjs";
const exactOperations = Object.freeze([
  "object.get_authenticated_info",
  "storage.object.delete_many",
  "storage.object.get_authenticated",
  "storage.object.sign",
  "storage.object.sign_many",
  "storage.object.upload",
  "storage.object.upload_update",
]);
const deniedOperations = Object.freeze([
  "storage.object.list",
  "storage.object.list_v2",
  "storage.s3.object.list",
  "storage.s3.bucket.list",
  "storage.object.info_authenticated",
  "object.head_authenticated_info",
  "storage.render.image_authenticated",
  "storage.object.copy",
  "storage.object.move",
]);

const { project, container } = disposableAuthStack();
assertStaticContract();
assertCatalogContract();
assertInstalledHelperContract();

const fixture = await prepareOfflineMediaFixture();
const { API_URL, PUBLISHABLE_KEY, SERVICE_ROLE_KEY, JWT_SECRET } = fixture.status;
assert.ok(JWT_SECRET, "Local Supabase JWT_SECRET is required for the spoof test");
const member = storageClient(PUBLISHABLE_KEY);
const intruder = storageClient(PUBLISHABLE_KEY);
const service = storageClient(SERVICE_ROLE_KEY);
const intruderEmail = `storage-operation-gate-${Date.now()}@example.invalid`;
const intruderPassword = `storage-operation-gate-${randomUUID()}`;
let intruderId;

try {
  const signedIn = await member.auth.signInWithPassword({
    email: offlineMediaFixture.email,
    password: offlineMediaFixture.password,
  });
  assert.ifError(signedIn.error);
  const memberToken = signedIn.data.session?.access_token;
  const memberId = signedIn.data.user?.id;
  assert.ok(memberToken && memberId);

  const created = await service.auth.admin.createUser({
    email: intruderEmail,
    email_confirm: true,
    password: intruderPassword,
  });
  assert.ifError(created.error);
  intruderId = created.data.user.id;
  const intruderSignIn = await intruder.auth.signInWithPassword({
    email: intruderEmail,
    password: intruderPassword,
  });
  assert.ifError(intruderSignIn.error);

  const signed = await member.storage
    .from("choir-files")
    .createSignedUrl(fixture.paths.pdf, 60);
  assert.ifError(signed.error);
  assert.ok(signed.data?.signedUrl);
  const issuedResponse = await fetch(signed.data.signedUrl);
  assert.equal(issuedResponse.status, 200);
  console.log("STORAGE_OPERATION_GATE|PASS|authorized_exact_and_issued_signed_url");

  const authenticatedDownload = await fetch(
    `${API_URL}/storage/v1/object/authenticated/choir-files/${encodePath(fixture.paths.pdf)}`,
    { headers: storageHeaders(PUBLISHABLE_KEY, memberToken) },
  );
  assert.equal(authenticatedDownload.status, 200);
  console.log("STORAGE_OPERATION_GATE|PASS|authenticated_exact_download");

  const hostedGatewayDownload = await fetch(
    `${API_URL}/storage/v1/object/info/choir-files/${encodePath(fixture.paths.pdf)}`,
    { headers: storageHeaders(PUBLISHABLE_KEY, memberToken) },
  );
  assert.equal(hostedGatewayDownload.status, 200);
  const deniedHead = await fetch(
    `${API_URL}/storage/v1/object/authenticated/choir-files/${encodePath(fixture.paths.pdf)}`,
    { method: "HEAD", headers: storageHeaders(PUBLISHABLE_KEY, memberToken) },
  );
  assert.notEqual(deniedHead.status, 200);
  console.log(
    "STORAGE_OPERATION_GATE|PASS|hosted_gateway_info_exact_download|head_info_denied",
  );

  const deniedForeign = await intruder.storage
    .from("choir-files")
    .createSignedUrl(fixture.paths.pdf, 60);
  assert.ok(deniedForeign.error);
  assert.equal(deniedForeign.data, null);
  const misleadingName =
    `${fixture.organizationId}/storage.object.sign/../../foreign.pdf`;
  const deniedMalformed = await member.storage
    .from("choir-files")
    .createSignedUrl(misleadingName, 60);
  assert.ok(deniedMalformed.error);
  console.log("STORAGE_OPERATION_GATE|PASS|foreign_and_malformed_exact_denied");

  const listStarted = performance.now();
  const listResponse = await fetch(
    `${API_URL}/storage/v1/object/list/choir-files`,
    {
      method: "POST",
      headers: {
        ...storageHeaders(PUBLISHABLE_KEY, memberToken),
        "content-type": "application/json",
      },
      body: JSON.stringify({
        limit: 100,
        offset: 0,
        prefix: fixture.organizationId,
        sortBy: { column: "name", order: "asc" },
      }),
    },
  );
  const listEvidence = await assertDeniedListing(listResponse, "list");
  const listElapsedMs = performance.now() - listStarted;
  assert.ok(listElapsedMs < 1_000, `Denied list took ${listElapsedMs.toFixed(2)} ms`);

  const listV2Started = performance.now();
  const listV2Response = await fetch(
    `${API_URL}/storage/v1/object/list-v2/choir-files`,
    {
      method: "POST",
      headers: {
        ...storageHeaders(PUBLISHABLE_KEY, memberToken),
        "content-type": "application/json",
      },
      body: JSON.stringify({
        limit: 100,
        prefix: fixture.organizationId,
        sortBy: { column: "name", order: "asc" },
        with_delimiter: true,
      }),
    },
  );
  const listV2Evidence = await assertDeniedListing(listV2Response, "list_v2");
  const listV2ElapsedMs = performance.now() - listV2Started;
  assert.ok(
    listV2ElapsedMs < 1_000,
    `Denied list-v2 took ${listV2ElapsedMs.toFixed(2)} ms`,
  );
  console.log(
    `STORAGE_OPERATION_GATE|PASS|raw_lists_denied|list_ms=${listElapsedMs.toFixed(2)}|list_v2_ms=${listV2ElapsedMs.toFixed(2)}`,
  );

  const querySpoof = await fetch(
    `${API_URL}/storage/v1/object/list/choir-files?storage.operation=storage.object.sign`,
    {
      method: "POST",
      headers: {
        ...storageHeaders(PUBLISHABLE_KEY, memberToken),
        "content-type": "application/json",
      },
      body: JSON.stringify({ limit: 100, prefix: fixture.organizationId }),
    },
  );
  const querySpoofEvidence = await assertDeniedListing(querySpoof, "query_spoof");

  const headerSpoof = await fetch(
    `${API_URL}/storage/v1/object/list/choir-files`,
    {
      method: "POST",
      headers: {
        ...storageHeaders(PUBLISHABLE_KEY, memberToken),
        "content-type": "application/json",
        "storage-operation": "storage.object.sign",
        "x-operation": "storage.object.sign",
        "x-storage-operation": "storage.object.sign",
      },
      body: JSON.stringify({ limit: 100, prefix: fixture.organizationId }),
    },
  );
  const headerSpoofEvidence = await assertDeniedListing(headerSpoof, "header_spoof");

  const spoofedToken = signJwt(JWT_SECRET, {
    aud: "authenticated",
    exp: Math.floor(Date.now() / 1000) + 3600,
    iat: Math.floor(Date.now() / 1000),
    iss: "supabase-demo",
    operation: "storage.object.sign",
    role: "authenticated",
    storage_operation: "storage.object.sign",
    sub: memberId,
    user_metadata: { operation: "storage.object.sign" },
  });
  const claimSpoof = await fetch(
    `${API_URL}/storage/v1/object/list/choir-files`,
    {
      method: "POST",
      headers: {
        ...storageHeaders(PUBLISHABLE_KEY, spoofedToken),
        "content-type": "application/json",
      },
      body: JSON.stringify({ limit: 100, prefix: fixture.organizationId }),
    },
  );
  const claimSpoofEvidence = await assertDeniedListing(claimSpoof, "claim_spoof");
  console.log(
    `STORAGE_OPERATION_GATE|PASS|enumeration_zero_disclosure`
      + `|list=${listEvidence.status}/${listEvidence.rows}`
      + `|list_v2=${listV2Evidence.status}/${listV2Evidence.rows}`
      + `|query_spoof=${querySpoofEvidence.status}/${querySpoofEvidence.rows}`
      + `|header_spoof=${headerSpoofEvidence.status}/${headerSpoofEvidence.rows}`
      + `|jwt_spoof=${claimSpoofEvidence.status}/${claimSpoofEvidence.rows}`,
  );

  const postgrest = await fetch(
    `${API_URL}/rest/v1/objects?select=id,bucket_id,name&limit=10`,
    {
      headers: {
        ...storageHeaders(PUBLISHABLE_KEY, memberToken),
        "accept-profile": "storage",
        "x-storage-operation": "storage.object.sign",
      },
    },
  );
  const postgrestBody = await postgrest.text();
  let postgrestRows = 0;
  if (postgrest.ok) {
    const rows = JSON.parse(postgrestBody);
    assert.deepEqual(rows, []);
    postgrestRows = collectStorageRows(rows).length;
  } else {
    assert.ok([400, 404, 406].includes(postgrest.status), postgrestBody);
  }
  console.log(
    `STORAGE_OPERATION_GATE|PASS|direct_postgrest_select_denied`
      + `|status=${postgrest.status}|rows=${postgrestRows}`,
  );

  const anonPrivate = await fetch(
    `${API_URL}/storage/v1/object/authenticated/choir-files/${encodePath(fixture.paths.pdf)}`,
    { headers: { apikey: PUBLISHABLE_KEY } },
  );
  assert.notEqual(anonPrivate.status, 200);
  console.log("STORAGE_OPERATION_GATE|PASS|anon_private_denied");

  assertSqlFailClosed(memberId, fixture.paths.pdf);
  console.log("STORAGE_OPERATION_GATE|PASS|sql_helpers_and_direct_select_fail_closed");
} finally {
  if (intruderId) {
    const removed = await service.auth.admin.deleteUser(intruderId);
    assert.ifError(removed.error);
  }
}

console.log("Storage operation-gate checks passed");

function assertStaticContract() {
  const policy = policySql("Read authorized exact Storage objects", "storage.objects");
  const policyOperations = Array.from(
    policy.matchAll(/'((?:storage|object)\.[a-z0-9_.]+)'/gu),
    (match) => match[1],
  );
  assert.deepEqual(policyOperations, exactOperations);
  for (const operation of deniedOperations) {
    assert.ok(!policyOperations.includes(operation), `${operation} is unexpectedly allowed`);
  }
  assert.match(policy, /storage\.allow_any_operation/u);
  assert.match(policy, /\(\s*SELECT storage\.allow_any_operation/u);
  assert.match(policy, /can_read_storage_object_candidate/u);
  assert.doesNotMatch(policy, /current_user_readable_storage_objects/u);

  const operationSource = execFileSync(
    "docker",
    [
      "exec",
      `supabase_storage_${project}`,
      "cat",
      "/app/dist/http/routes/operations.js",
    ],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  );
  for (const operation of [...exactOperations, ...deniedOperations]) {
    assert.ok(operationSource.includes(`"${operation}"`), `${operation} not installed`);
  }

  const runtimeFiles = ["app", "components", "lib"]
    .flatMap((directory) => listRuntimeFiles(directory));
  let protectedListCallers = 0;
  for (const file of runtimeFiles) {
    const source = readFileSync(file, "utf8");
    const matches = source.match(
      /(?:\.storage\s*\.\s*from\([\s\S]{0,300}?\.list\s*\(|\/storage\/v1\/object\/list(?:-v2)?\b)/gu,
    ) ?? [];
    protectedListCallers += matches.length;
    assert.equal(matches.length, 0, `Authenticated raw Storage listing remains in ${file}`);
  }
  console.log(
    `STORAGE_OPERATION_GATE|PASS|static_allowlist_and_call_sites|runtime_protected_list_callers=${protectedListCallers}`,
  );
}

function assertCatalogContract() {
  const result = localPsql(`
    select jsonb_build_object(
      'allow_only', to_regprocedure('storage.allow_only_operation(text)') is not null,
      'allow_any', to_regprocedure('storage.allow_any_operation(text[])') is not null,
      'migration', exists (
        select 1 from storage.migrations where id=58 and name='operation-ergonomics'
      ),
      'policy_count', (
        select count(*) from pg_policy
        where polrelid='storage.objects'::regclass and polcmd in ('r','*')
      ),
      'policy', (
        select polname from pg_policy
        where polrelid='storage.objects'::regclass and polcmd='r'
      ),
      'operation_initplan', (
        select pg_get_expr(polqual, polrelid)
          like '%SELECT storage.allow_any_operation%'
        from pg_policy
        where polrelid='storage.objects'::regclass and polcmd='r'
      ),
      'old_helper_absent', to_regprocedure(
        'private.current_user_readable_storage_objects()'
      ) is null,
      'owner', (
        select relowner::regrole::text from pg_class
        where oid='storage.objects'::regclass
      ),
      'rls', (
        select relrowsecurity from pg_class where oid='storage.objects'::regclass
      )
    );
  `);
  const catalog = JSON.parse(result.trim());
  assert.deepEqual(catalog, {
    allow_any: true,
    allow_only: true,
    migration: true,
    old_helper_absent: true,
    operation_initplan: true,
    owner: "supabase_storage_admin",
    policy: "Read authorized exact Storage objects",
    policy_count: 1,
    rls: true,
  });
  console.log("STORAGE_OPERATION_GATE|PASS|catalog_contract");
}

function assertInstalledHelperContract() {
  const allowed = exactOperations.map(sqlLiteral).join(", ");
  const denied = ["storage.object.list", "storage.object.list_v2"]
    .map(sqlLiteral)
    .join(", ");
  localPsql(`
    do $contract$
    declare
      operation_name text;
    begin
      foreach operation_name in array array[${allowed}]::text[] loop
        perform pg_catalog.set_config('storage.operation', operation_name, true);
        if not storage.allow_only_operation(operation_name)
           or not storage.allow_any_operation(array[${allowed}]::text[]) then
          raise exception 'Installed Storage helper rejected exact operation %', operation_name;
        end if;
      end loop;

      foreach operation_name in array array[${denied}]::text[] loop
        perform pg_catalog.set_config('storage.operation', operation_name, true);
        if storage.allow_any_operation(array[${allowed}]::text[]) then
          raise exception 'Installed Storage helper admitted enumeration operation %', operation_name;
        end if;
      end loop;

      perform pg_catalog.set_config('storage.operation', '', true);
      if storage.allow_any_operation(array[${allowed}]::text[])
         or storage.allow_only_operation(null)
         or storage.allow_any_operation(array[]::text[]) then
        raise exception 'Installed Storage helpers did not fail closed';
      end if;
    end;
    $contract$;
  `);
  console.log(
    "STORAGE_OPERATION_GATE|PASS|installed_helper_contract|download_sign_sign_many_upload_upsert_update_delete_many_allowed|list_list_v2_denied",
  );
}

function assertSqlFailClosed(userId, objectName) {
  const escapedName = sqlLiteral(objectName);
  const result = localPsql(`
    begin;
    set local role authenticated;
    select set_config(
      'request.jwt.claims',
      json_build_object('sub', ${sqlLiteral(userId)}, 'role', 'authenticated')::text,
      true
    );
    select concat_ws('|',
      storage.operation() is null or storage.operation() = '',
      storage.allow_only_operation('storage.object.list'),
      storage.allow_only_operation('object.list'),
      storage.allow_only_operation('object'),
      storage.allow_only_operation('storage.object.unknown'),
      storage.allow_only_operation(''),
      storage.allow_only_operation(null),
      storage.allow_only_operation('OBJECT.LIST'),
      storage.allow_any_operation(array[]::text[]),
      (select count(*) from storage.objects),
      (select count(*) from storage.objects
       where bucket_id='choir-files' and name=${escapedName})
    );
    rollback;
  `).trim().split(/\r?\n/u).filter(Boolean).at(-1);
  assert.equal(result, "t|f|f|f|f|f|f|f|f|0|0");
}

async function assertDeniedListing(response, label) {
  if (response.status !== 200) {
    assert.fail(`${label}: HTTP ${response.status}: ${await response.text()}`);
  }
  const payload = await response.json();
  const exposed = collectStorageRows(payload);
  assert.deepEqual(exposed, [], `${label} exposed Storage rows`);
  return { rows: exposed.length, status: response.status };
}

function collectStorageRows(value) {
  if (Array.isArray(value)) {
    return value.flatMap((item) => collectStorageRows(item));
  }
  if (!value || typeof value !== "object") return [];
  if (typeof value.name === "string" || typeof value.id === "string") {
    return [value];
  }
  return Object.values(value).flatMap((item) => collectStorageRows(item));
}

function storageClient(key) {
  return createClient(API_URL, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

function storageHeaders(apiKey, token) {
  return { apikey: apiKey, authorization: `Bearer ${token}` };
}

function encodePath(value) {
  return value.split("/").map(encodeURIComponent).join("/");
}

function signJwt(secret, payload) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const unsigned = `${encode({ alg: "HS256", typ: "JWT" })}.${encode(payload)}`;
  const signature = createHmac("sha256", secret)
    .update(unsigned)
    .digest("base64url");
  return `${unsigned}.${signature}`;
}

function listRuntimeFiles(directory) {
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.[jt]sx?$/u.test(entry.name))
    .map((entry) => `${entry.parentPath}/${entry.name}`);
}

function localPsql(sql) {
  return runLocalPsql(sql, container);
}

function sqlLiteral(value) {
  return `'${String(value).replaceAll("'", "''")}'`;
}

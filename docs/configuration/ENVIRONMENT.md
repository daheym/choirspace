# Configuration reference

[Deutsch](ENVIRONMENT.de.md) · [Installation](../installation/SELF_HOSTING.md) · [Maintenance jobs](../operations/MAINTENANCE.md)

Use a separate checkout and separate keys for each environment. Start with
[.env.example](../../.env.example) for a hosted project. For the local stack
run `pnpm setup:local` after `pnpm db:start`. The latter setup writes a new
`.env.local` and refuses to replace an existing one.

## Web application

Use `.env.local` at the repository root on the operator's workstation and
Vercel's **Production** environment for the deployment. Set each variable
separately. Do not upload dotenv files. Use the same values for build and
runtime. Rebuild and redeploy after **any** change in these tables. Restart a
local server. Next embeds `NEXT_PUBLIC_` values in browser code. Other settings
stay on the server unless marked as displayed. The values in angle brackets
below are descriptions. Replace them before use.

Run `pnpm setup:check` from the repository root. It validates formats and
project identity offline. `pnpm db:verify` checks the database separately.
Missing required settings stop the check, development server and production
build. Do not paste credentials into issue reports, command arguments or logs.
Shell variables take precedence over dotenv files. Keep this checkout free of
other `.env*` files. The check loads Next production settings.

| Variable | Requirement and visibility | Source, example and effect |
|---|---|---|
| `NEXT_PUBLIC_SITE_URL` | Required, public | The stable Vercel URL or your domain, e.g. `https://choir.example.org`. Use an origin without a path. Auth links and calendar subscriptions use it. HTTP is allowed on loopback, e.g. `http://localhost:3000`. |
| `NEXT_PUBLIC_SUPABASE_URL` | Required, public | Supabase Project URL, e.g. `https://yourprojectreference.supabase.co`. Use the standard hosted origin. The sample reference is deliberately rejected. Use the generated CLI origin locally. |
| `EXPECTED_SUPABASE_PROJECT_REF` | Required for hosted, server identifier | Project ref shown by Supabase, 20 lowercase letters or digits. Use `local` on loopback. Missing or conflicting hosted pins stop privileged and regular server clients. |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Required unless using the legacy alternative, public | Publishable key from Supabase API Keys, `sb_publishable_<value>`. Identifies the project. Per-user access is enforced by Auth and row-level security. |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Optional legacy public alternative | Legacy `anon` JWT from the same project. Omit the publishable-key assignment entirely if using this. Never use a privileged JWT. Omit the legacy field on new installations. |
| `SUPABASE_SERVICE_ROLE_KEY` | Required, **server secret** | A secret key from Supabase API Keys, `sb_secret_<value>`, or a legacy `service_role` JWT. Required for privileged Auth and server operations. Never prefix with `NEXT_PUBLIC_`. |
| `CALENDAR_SUBSCRIPTION_ENCRYPTION_KEY` | Required, generated **server secret** | `pnpm setup:key` appends 32 random bytes in standard base64 to `.env.local` without printing them. Remove any empty assignment first. Local setup generates it directly. Keep the same value across builds and restore it with the database. Losing it breaks access to existing encrypted feed secrets. |
| `SUPABASE_URL` | Optional server identifier | Defaults to the public Project URL. If used it must address the same project. Use the origin only. Required separately by the hosted Storage worker. |

[Supabase API keys](https://supabase.com/docs/guides/api/api-keys) and
[Vercel environment scoping](https://vercel.com/docs/environment-variables)
explain the provider controls. For hosted operator access use the separate
[database settings](#workstation-only) below.

## Optional application settings

| Variable | Example and source | Default or omission |
|---|---|---|
| `OPERATOR_NAME` | Public display, `Example Community Choir` | Operator supplies a responsible name. The legal page warns if absent. This is separate from the choir display name in settings. |
| `OPERATOR_ADDRESS` | Public display, `"Example Street 1\nExample City"` | Operator supplies public address lines. Omitted lines stay blank. Use a separate legal notice if appropriate. |
| `OPERATOR_CONTACT_EMAIL` | Public display, `office@example.org` | Public contact supplied by the operator. Missing contact shows a warning. This does not control delivery. |
| `OPERATOR_LEGAL_URL` | Public link, `https://choir.example.org/legal` | An operator-published HTTPS page without credentials, query or fragment. Omit to hide the link. |
| `OPERATOR_PRIVACY_URL` | Public link, `https://choir.example.org/privacy` | Same URL rules. Omit to hide the link. Review your own privacy information before inviting anyone. |
| `CHOIR_INVITATION_EXPIRY_HOURS` | Server setting, `24` | 1–168 whole hours. Defaults to 24 for new choir invitations. Supabase token expiry is a separate limit. |
| `MUSICXML_PLAYBACK_ROLLOUT` | Server setting, `general` or `disabled` | Defaults to `general` for eligible files. The file must have playback enabled. |
| `MUSICXML_SCORE_FOLLOWING_ROLLOUT` | Server setting, `general`, `admin_preview` or `disabled` | Defaults to `general`. The preview scope limits following to administrators. |
| `CHOIRSPACE_WRITE_FREEZE` | Server setting, `1` during maintenance | Omit or set `0` for normal operation. `1` blocks normal app writes and first-owner setup. It cannot stop provider access, cron or external clients. |

The operator controls these settings. A warning about incomplete operator
details does not prevent local tests. It requires review before launch.

## Workstation only

Keep the following in a private `.env.setup` next to `.env.local` or inject
them into the one command from a secret manager. No web deployment uses them.
Re-run the relevant command after changes. Do not put database credentials
in a deployment, in the remote URL of your Git repository or in an npm script.

| Variable | Source and example | Requirement and omission |
|---|---|---|
| `CHOIRSPACE_SETUP_DATABASE_URL` | **Secret**. Copy the direct or session pooler URI from Supabase Connect, including the percent-encoded database password. See [Supabase setup](../installation/SUPABASE.md). | Hosted `db:verify`, `setup:owner`, `db:backup` and `db:restore-storage` require it. No query or fragment. Local commands use the matching CLI instance. |
| `CHOIRSPACE_DB_CA_FILE` | Private path to the project's CA certificate, e.g. `/private/supabase-ca.crt` | Optional if certificate validation already works. Setup uses Node trust and backup uses libpq verification. Supply the certificate if direct TLS needs it. |
| `SUPABASE_BACKUP_DIR` | Private absolute path on an encrypted volume, e.g. `/private/choir-backups` | Required by `db:backup` unless `--output` is specified. The output must be outside the checkout. |
| `SUPABASE_BACKUP_PG_BIN` | Optional trusted PostgreSQL 17 tools directory, e.g. `/usr/lib/postgresql/17/bin` | Defaults to PATH. Also available in the backup test shell. |
| `SUPABASE_ACCESS_TOKEN` and `SUPABASE_DB_PASSWORD` | **Secrets** from the operator account and project. Use CLI login and password prompts instead when working interactively. | Optional CLI environment for trusted non-interactive use. The CLI does not use `.env.setup` automatically. Never forward to the app. |
| `SUPABASE_PREFLIGHT_MEMBER_ACCESS_TOKEN` and `SUPABASE_PREFLIGHT_ADMIN_ACCESS_TOKEN` | **Secrets**, short-lived Auth sessions from separate synthetic test accounts on your isolated hosted test site. | Only required by the optional full `preflight:musicxml-release`. Export in a trusted process. Omission stops that check. Clear immediately afterwards. |

Unset `PGHOSTADDR`, `PGPORT` and `PGSERVICE` for the backup command. It rejects
ambient overrides. It sets `PGPASSWORD` internally and uses a restricted
subprocess environment. Never pass a database password on the command line.

## Separate maintenance host

No external worker runs by default. These variables are **server-only** and
read from the job process environment at every invocation. Reconfigure and
restart that job after changes. No app redeploy is needed. Both hosted runners
require the server key, `SUPABASE_URL` and `EXPECTED_SUPABASE_PROJECT_REF`
described above. The Auth runner can fall back to `NEXT_PUBLIC_SUPABASE_URL`.
Never grant these variables to pull requests. Start with [maintenance](../operations/MAINTENANCE.md).

| Variable | Example or default | Requirement and source |
|---|---|---|
| `CHOIRSPACE_WORKER_PROJECT_REF` | Same project reference, set separately | Required. Independently confirm the project at the job host. No default. |
| `GLOBAL_AUTH_IDENTITY_DELETION_ENABLED` | `false` | Operator permission. Only literal `true` plus `--execute` permits an Auth claim. Dry runs require no enable flag. |
| `GLOBAL_AUTH_IDENTITY_DELETION_BATCH_SIZE` | `15` | Optional positive integer, capped at 25. `--limit=N` can lower the cap. |
| `STORAGE_JANITOR_MODE` | `dry-run` | Required for the hosted Storage worker. Operator selects `dry-run`, `observe` or `delete`. The command separately requests a mode and defaults to reads. |
| `STORAGE_JANITOR_DELETE_ENABLED` | `false` | Set explicitly. Only `true` combined with both delete mode selections permits deletion. |
| `STORAGE_JANITOR_BATCH_SIZE` | `25` | Optional operator limit, 1–50. |
| `STORAGE_JANITOR_CLEANUP_DELAY_MINUTES` | `15` | Optional delay, 15–10080. |
| `STORAGE_JANITOR_RESERVATION_GRACE_HOURS` | `24` | Optional grace, 24–720. |
| `STORAGE_JANITOR_UNBOUND_MINIMUM_AGE_DAYS` | `30` | Optional minimum age, 30–365. Unknown files still block cleanup. |
| `STORAGE_JANITOR_UNBOUND_REOBSERVATION_HOURS` | `24` | Optional repeat observation interval, 24–720. |

## Build platform and tests

Only the first row is a manual Vercel setting for the recommended procedure.
Provider metadata and test switches are not application secrets. Test
passwords and local keys are secrets even when short-lived.

| Name | Owner, example and behavior |
|---|---|
| `ENABLE_EXPERIMENTAL_COREPACK` | Vercel build setting `1` selects the package manager pinned in `package.json`. Otherwise platform detection may pick another version. Redeploy after changes. |
| `NODE_ENV`, `PORT` | Next selects development or production. Local port defaults to `3000`. If changed, restart, update the site origin and align Auth redirects. |
| `VERCEL`, `VERCEL_ENV`, `VERCEL_URL`, `VERCEL_PROJECT_PRODUCTION_URL` | Vercel-provided deployment signals and hostnames. Omit locally. Preview links can use the generated preview host. Owner setup refuses preview mode. The site setting is still required. Use separate preview projects and synthetic data. |
| `VERCEL_GIT_COMMIT_SHA` | Vercel build revision for the worker cache. A local build uses `.next/BUILD_ID`. Rebuild to change it. |
| `NEXT_TELEMETRY_DISABLED` | Optional operator opt-out for Next tooling, `1`. The application adds no analytics integration. |
| `SUPABASE_DB_CONTAINER`, `PDF_ANNOTATIONS_DB_CONTAINER`, `OFFLINE_MEDIA_SUPABASE_WORKDIR` | Local Docker container names and CLI directory assigned by the disposable replay runner. Leave unset. Some read-only and transactional tests otherwise use `choirspace-local`. Fixture writers require a generated project. |
| `OFFLINE_MEDIA_E2E_PORT`, `CONCERT_MODE_E2E_PORT`, `MUSICXML_BROWSER_PORT` | Optional local test ports, defaults `3199`, `3198` and `3201`. Keep the standard ports for the included Auth redirect list. |
| `OFFLINE_MEDIA_E2E_BASE_URL`, `MUSICXML_BROWSER_BASE_URL` | Local test origins. The first is supplied by the runner. The second can point to an existing loopback development server instead of starting one. |
| `CHOIRSPACE_E2E_OWNER`, `CHOIRSPACE_E2E_MEMBER`, `CHOIRSPACE_E2E_PRIVACY` | **Test-only secrets**, generated by the fixture runner and passed to child processes. Leave unset. |
| `GLOBAL_AUTH_IDENTITY_DELETION_TEST_MODE` | Test runner only. `true` selects a loopback target and refuses hosted projects. Unset elsewhere. |
| `MEASURE_ENTRY_TEST_DATABASE`, `AUDIT_STORAGE_DEBUG` | Optional local test database name and diagnostics. Leave unset to use migration history checks and normal output. Keep debug output private. |
| `SUPABASE_BACKUP_INTEGRATION` | Test switch `1` enables a temporary native PostgreSQL cluster and restore. Otherwise the integration test is reported as skipped. |

Do not copy the CLI status output. It includes local Auth, database and
service secrets. SMTP credentials belong to Supabase Auth. There is no app
SMTP account, notification push key, VAPID key, analytics token or billing
configuration. See [network and data flow](../development/ARCHITECTURE.md).

# Test a change

[Local setup](LOCAL_DEVELOPMENT.md) · [Architecture](ARCHITECTURE.md) · [Database checklist](../TROUBLESHOOTING.md#database-security-ci-checklist)

Use Node 24, pnpm 11.3.0, Git, Docker with Linux containers, Python 3.11+
and the pinned Playwright browsers. Use a trusted disposable workstation
with no hosted credentials. Run from the repository root in order. Never
publish browser traces, mailbox captures, backup data or dotenv files.
Leave space for image downloads and stop any other server in this checkout.

## Fast checks and a production build

`node scripts/product-behaviour-check.mjs` checks both message catalogues,
audience and transfer helpers, and paged completion reads.
`node scripts/release-check.mjs` checks tracked links and paired guide structure.
Stage new files before the packaging check. Review translated meaning manually.

```sh
pnpm install --frozen-lockfile
pnpm run test:release
pnpm run test:licenses
pnpm lint
pnpm typecheck
pnpm run test:core
pnpm run audit:supabase-connections
python3 scripts/musescore-export-resource-check.py
```

On Windows use `python` if that is the Python 3 executable. The core runner
checks configuration, translations, access, email, calendar, media, playback,
practice, annotations, management, migration history and offline contracts.
The release check examines the Git file list, local Markdown links and
anchors, packaging, version and CI. The license check compares the lockfile,
[SBOM](../../licenses/sbom.cdx.json), notices and reviewed assets. For updates
follow [the catalog instructions](../../THIRD_PARTY_NOTICES.md).

Start a [fresh local installation](LOCAL_DEVELOPMENT.md) once. Run these
checks with that stack active. Omit `--empty` if accounts already exist.

```sh
pnpm setup:check
pnpm db:verify -- --empty
pnpm run test:local-database
pnpm run test:database-types
pnpm build
pnpm run test:client-artifacts
node scripts/offline-restart-check.mjs
```

The restart check requires Chromium. It replaces the built service worker
in a disposable browser profile with synthetic precache responses. It
checks a retained encrypted file, separate memberships, manual mode and
pause across process restarts and cache refreshes.

Run the artifact check in the same environment as the build. It scans
browser outputs and static pages for configured secrets, verifies generated
workers and checks the pitch processor in the service worker. It cannot
certify every runtime response. Inspect the browser and server separately.
Use the [operator rehearsal](../installation/FIRST_OWNER.md) for a manual pass.

## Browser and audio

```sh
pnpm exec playwright install --with-deps chromium webkit
pnpm run test:browser
```

On a workstation with dependencies already installed use
`pnpm exec playwright install chromium webkit`. The browser checks run
local fixtures, including MusicXML, mobile layouts and offline transitions.
A working network interface is needed to simulate going offline. No external
member or music services are required. On a WebKit host with AudioContext
also run these commands.

```sh
node scripts/tone-playback-browser-check.mjs --webkit
node scripts/voice-mixer-browser-check.mjs --webkit
```

Some Playwright WebKit builds on Windows lack AudioContext. Treat a
`PARTIAL` result as incomplete. Recheck on Linux or macOS with Web Audio.
Simulated Apple device detection does not test physical hardware. Check
silent mode, Bluetooth, interruptions, touch gestures, home-screen launch
and offline files on real devices before relying on them for a concert.

## Disposable database suites

```sh
node scripts/product-upgrade-check.mjs
node scripts/product-offline-api-check.mjs
pnpm run test:db-bootstrap
pnpm run test:setup-installation
pnpm run test:musicxml-query-contract
pnpm run test:storage-janitor:local
pnpm run test:db-replay -- --full --with-auth --with-browser
```

These runners create separate projects in `build/`, apply migrations to
empty PostgreSQL and dispose of their own containers and volumes. Reserve
local ranges 28820–28827, 28920–28927, 28940–28947, 28960–28967 and 28970–28977.
Browser checks also use ports around 3198–3201. Run suites sequentially.

- The [populated upgrade check](../../scripts/product-upgrade-check.mjs)
  starts from the two original migrations, records an explicit completion
  and upgrades the fixture. It checks cleanup, competing wrap-up saves
  and task and membership deletion. It reserves database port 28972.
- The [offline API check](../../scripts/product-offline-api-check.mjs)
  uses a fresh local Auth and PostgREST stack on database port 28962.
  It exercises the real snapshot and completion queries as a synthetic
  member, including more than one page and inaccessible links.
- Bootstrap rejects a second baseline and verifies a temporary forward
  migration. The installation runner exercises the real Auth API, mail
  capture, interruption, retries, membership, invitations, drift detection
  and escalation denial.
- The full replay combines schema, permission, performance and SQL tests
  with a deterministic [test repertoire](../../supabase/tests/synthetic_repertoire.sql)
  inside its own database. Auth adds API, Storage and session checks. The
  final option runs Chromium through a production build. A failure at any
  stage fails the command. Read `DATABASE_CHECK` and Playwright summaries.
- The replay writes test-specific Next build outputs. **Rebuild with the
  intended environment before running the app again.** Never deploy test
  outputs. Keep the fixture scripts, test flags and direct SQL out of real
  installations. Do not point individual replay tasks at a normal project.
- A manual SQL migration or authorization change also needs a review of
  the exact grants and an application test for the affected role. See
  [Contributing](../../CONTRIBUTING.md).

## Backup tests

`pnpm run test:backup` runs the local integrity, isolation and Storage
tests. For the live temporary cluster, install PostgreSQL 17 tools including
`initdb`, `pg_ctl`, `psql`, `pg_dump`, `pg_dumpall` and `pg_restore`
and run as a non-root user. Set `SUPABASE_BACKUP_PG_BIN` to their directory
if needed.

```sh
SUPABASE_BACKUP_INTEGRATION=1 pnpm run test:backup
```

In PowerShell set `$env:SUPABASE_BACKUP_INTEGRATION = "1"` first, then run
`pnpm run test:backup`. Confirm there is no skipped test. Also rehearse
[recovery](../operations/BACKUP_RESTORE.md) with an independent project.

## Hosted verification

Follow the [hosted checklist](../installation/SELF_HOSTING.md#5-verify-the-hosted-installation)
on a dedicated test deployment. The optional `pnpm run preflight:musicxml-release`
performs live reads using the linked CLI project, matching API configuration
and short-lived member and admin [session variables](../configuration/ENVIRONMENT.md#workstation-only).
Inject these into a trusted process with synthetic accounts and a visible
piece with MusicXML. Never use a production user's session. This command is
outside the local CI path. A local build or anonymous probe cannot demonstrate
hosted authorization.

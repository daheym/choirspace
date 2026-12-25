# How Choirspace fits together

[Local setup](LOCAL_DEVELOPMENT.md) · [Verification](TESTING.md) · [Configuration](../configuration/ENVIRONMENT.md)

[User guide in English and German](../guide/README.md) · [Product behaviour audit](PRODUCT_BEHAVIOUR.md)

One installation serves one choir. Ensembles, projects and voice groups
divide musical work inside that choir. Two installations have independent
origins, credentials, data, Storage and browser state. Never share a
Supabase project between them.

## Requests and authority

1. `app/` uses the Next.js App Router, React and TypeScript. `proxy.ts`
   handles session refresh, protected routes, the maintenance switch and
   the public `/app` shortcut. `/` resolves the signed-in destination.
   `/app/calendar?view=month` redirects to the equivalent choir path with its
   query intact. The canonical prefix is `/o/00000000-0000-0000-0000-000000000001`.
   The same constant identifies the singleton settings and branding. Links
   with a different choir ID under `/o` or `/api/o` fail closed.
2. Server components load the authenticated choir, membership and ensemble
   before rendering. Server Actions check actor, role and target. The
   ordinary Data API client uses the caller's session and PostgreSQL
   row-level security. An unguessable object name or a hidden link cannot
   authorize an operation. See [ensemble scope](ENSEMBLES.md).
3. Supabase Auth manages passwords, recovery and invitation verification.
   Email templates put the one-time hash in a fragment. A user action
   continues the flow. Preserve cookies, refresh responses, one-time intent
   checks and redirect restrictions. `/register` explains invitation-only
   membership. A pending account must complete password setup.
4. The privileged server client is limited to explicit operator or application
   functions. Keep its credentials out of page props, client imports, URLs
   and logs. `scripts/setup-owner.mjs` verifies the database, serializes
   initial setup, creates a marked Auth identity, commits an active owner
   membership with its linked profile and requests email delivery. Subsequent
   management uses the normal permissions and last-owner checks.

## Application data

The two initial [SQL migrations](../../supabase/migrations) create and
constrain the application. In version 1.0.0, `public` holds 51 tables and
`private` holds eight. All 59 have RLS enabled. The application adds hooks to
managed Auth and policies on Storage. Preserve explicit grants, scoped
non-login owners and the empty search path of privileged functions. A
[schema change](../../CONTRIBUTING.md) needs both denial and success tests.
`pnpm db:verify` checks migration versions and key security invariants.

Member data includes account state, attendance, assignments, annotations and
compact activity records. Managers can see engagement information. Past
attendance can remain anonymized after membership removal. Closing an account
ends access and queues separate identity cleanup. Three database schedules
and two optional external workers have different responsibilities. See
[maintenance](../operations/MAINTENANCE.md) and review all policies with the
operator before processing member data.

A private file has a bucket, object path and application binding. Uploads
reserve paths before finalization. The app checks audience and access for
reads. The logo is intentionally public. Keep uploads, signed access and
cleanup tied to the same project. Never publish Storage lists or sign
arbitrary user-supplied paths. Suspending web writes does not pause direct
API clients, background processes or SQL.

## Music and installed app

- The build compiles a Node MusicXML worker and a browser worker. The server
  bundle must include the generated Node worker. alphaTab and OpenSheetMusicDisplay
  handle notation, with playback subject to supported score structure and
  the file's settings. PDF rendering uses React-PDF and PDF.js. The mixer
  synchronizes tracks and supports tempo changes through SoundTouchJS.
  See [assets and licenses](../../ASSET_LICENSES.md).
- `app/manifest.ts` describes a standalone PWA. Serwist builds `app/sw.ts`
  with a static asset allowlist and an offline document fallback. Navigations
  and protected requests stay out of generic runtime caches. The app manages
  its own member snapshots and encrypted media in browser storage, including
  IndexedDB. Verify account partitions, logout cleanup and stale-access guards
  before changing this code. Limit offline use to personal devices.
- [Learning selection](../../lib/offline/automatic-selection.ts) reads active
  ensemble links in ordered pages of 100. It checks row counts, cursor
  order and a 2 MiB limit on serialized link metadata. An incomplete list
  fails the check. It cannot replace a snapshot or revoke a package.
  [Synchronization](../../lib/offline/sync-manager.ts) processes unique
  ensemble and piece pairs sequentially, reuses unchanged encrypted files
  and records a successful pass only when all selected packages finish.
  Individual authorization denials still apply immediately.
- Replacing an audio object invalidates its active measure maps and related
  timing offsets. Affected mixer sets must be checked again. Inactive map
  rows are retained. The change does not align music automatically.
- Offline authority expires after 30 days without online verification and
  can end earlier. Local data cannot be remotely revoked on a disconnected
  device. Keep member material out of public caches. Reopening online after a
  change is part of the [update procedure](../operations/UPDATING.md).
- Interface text lives in `messages/en.json` and `messages/de.json`.
  Keep both locales aligned. Organizational names and uploaded content are
  shown as entered. `/dev/musicxml-playback-spike` is development-only.

## Runtime connections

| Caller | Destination | Why and when |
|---|---|---|
| Browser | Operator’s HTTPS application origin | Pages, actions, cookies, static assets, local fonts, workers, PWA updates and private file endpoints |
| Browser and Node server | Configured Supabase Project URL | Auth, PostgREST, Storage API and file transfers. The hosted resumable upload endpoint also uses `PROJECT_REF.storage.supabase.co`. |
| Auth | Operator’s SMTP provider, then recipient's mailbox | Invitation, magic link, setup and recovery messages. Local delivery ends in Mailpit. |
| Calendar client or provider | Operator’s personal [calendar feed](../architecture/calendar-subscriptions.md) | Periodic reads using the private subscription URL. Anyone with the link can fetch the feed. |
| Browser, by choice | YouTube and its delivery services, or external sites added by the operator | The [embedded player](https://support.google.com/youtube/answer/171780?hl=en) loads from `www.youtube-nocookie.com` when selected. The service receives the browser's network request and site origin. Ordinary links open the selected target. |
| Operator tools and optional workers | Operator’s Supabase project | Direct/session PostgreSQL, CLI management, backup, byte recovery, optional checks and account or Storage cleanup |

No maintainer account, license service, external font provider or app analytics
endpoint is required. Hosting, DNS, mail and calendar providers may process
traffic and logs. Set retention and redact paths containing personal links.
Build and test tooling may separately fetch packages, browser binaries,
Docker images and license sources. Provider integrations remain the
operator's responsibility.

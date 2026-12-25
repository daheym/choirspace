# Troubleshoot an installation

[Deutsch](TROUBLESHOOTING.de.md) · [Installation](../installation/SELF_HOSTING.md) · [Recovery](BACKUP_RESTORE.md)

For singers and choir admins start with [common problems](../guide/en/troubleshooting.md),
[offline preparation](../guide/en/offline-mode.md) or [calendar subscriptions](../guide/en/calendar-and-events.md).

Start with the exact deployed revision and an operator checkout of the same
version. Determine whether the problem affects one device, one account or
everyone. Record only the action, time, status and sanitized error category.
Never share an email link, calendar URL, password, code, cookie, CLI status
output, database URI, archive or network capture. Follow [Security](../../SECURITY.md)
for confidential reports.

## Build and configuration

- **Install or build fails.** Check `node --version` (24.x), `pnpm --version`
  (11.3.0) and disk space. Use `pnpm install --frozen-lockfile` including
  development dependencies in a clean checkout. Preserve the lockfile.
  Run `pnpm setup:check`, `pnpm build` and `pnpm test:client-artifacts`.
  Stop other Next processes in that checkout. On Vercel check the branch,
  project root, runtime, Corepack, full build command and variable scope in
  the [deployment guide](../installation/VERCEL.md).
- **Missing setting or wrong target.** Compare variable names with the
  [reference](../configuration/ENVIRONMENT.md). Check inherited shell values,
  quotes, whitespace and stale dotenv files. Use the same exact Project URL
  and expected reference everywhere. Use an origin without a path. Restart
  or rebuild after changes. Restore an existing calendar key from secure
  storage. Generate one only for a new installation.
- **Unexpected read-only mode.** Check `CHOIRSPACE_WRITE_FREEZE` on the active
  build. End an authorized [maintenance window](MAINTENANCE.md) only after
  checking outstanding writes, data integrity and rollback status.

## Database and first owner

- **Local stack fails.** Start Docker with Linux containers. Check free disk
  space, image downloads, ports 29510–29517, the project ID and whether a
  previous local installation owns those resources. Use `pnpm db:start` and
  `pnpm db:migrate`. Use an isolated engine for a fresh rehearsal. Never
  reset an unknown project or reuse test data for a deployment.
- **Hosted migration or verification fails.** Verify the linked project ref,
  direct host or session pooler on port 5432, encoded password and CA. For
  IPv4-only connections try the session pooler. Inspect
  `pnpm exec supabase migration list --linked`. Check role creation,
  extension availability, grants and provider-owned objects. Stop on schema
  drift, insufficient privileges or unexpected policies. Follow
  [failed migrations](UPDATING.md#recover-from-failure). Never grant public
  access to make a check pass.
- **First owner missing.** Use `pnpm db:verify`. Use `--empty` only before
  provisioning anyone. Confirm the login address and owner of the actual
  project. Retry an interrupted setup with the same arguments. Use
  `--resend` only after fixing delivery and observing the cooldown.
  Existing memberships block setup. See [First owner](../installation/FIRST_OWNER.md).
- **First invitation or membership change fails with a safe-update error.**
  Confirm that all seven migrations ran, including
  `20261223101510_constrain_owner_lock.sql`. Keep the provider's protection
  on. Check the existing pending entry before retrying. Do not create a
  duplicate Auth user. Transfer ownership to an active administrator before
  removing the last owner.

## Access and email

- **No message.** In local mode check [Mailpit](http://127.0.0.1:29514).
  Hosted operators should check the recipient, Auth delivery logs, SMTP
  verification, bounces and spam. The default sender can reject non-team
  recipients. A neutral reset response does not prove delivery. Respect
  [rate limits](https://supabase.com/docs/guides/auth/rate-limits). Wait for
  the interval, lower batch sizes and retry just the affected address.
- **Wrong host, expired or reused link.** Verify the Site URL, redirect
  patterns and all three [templates](../installation/EMAIL.md). Use the
  latest email on the correct origin. Preserve the fragment. Disable link
  tracking. Check both invitation and Auth expiry. Use the recovery code
  only in the matching recovery flow. An administrator can resend an
  unconfirmed invitation. Leave public registration off.
- **No ensemble or music.** Clear list filters. Verify active membership,
  accepted invitation, ensemble participation, voice group, guest expiry,
  piece publication and audience. An administrator who sings can join in
  ensemble settings. A hidden admin link or a 404 for a member may be the
  intended access control.

## Files and practice

- **Upload or download fails.** Check file type, size, bucket limits and
  [project limits](../installation/SUPABASE.md). For HTTP 413 check the
  [hosting limit](../installation/VERCEL.md) as well. Allow the project's
  Storage and resumable upload hosts. Verify buckets and policies with
  `pnpm db:verify`. Check authorization and the upload reservation. Use
  the app to upload. A manually copied file may have no valid binding.
  Keep scores and recordings private.
- **Blank score or no sound.** Test the [small examples](../installation/FIRST_OWNER.md#test-a-rehearsal).
  Check the volume and audio device and tap Play again. Try a current
  browser. Check worker responses and memory. Use plain `.musicxml` or
  `.xml` for generated playback. Compressed `.mxl` is display-only.
  Complex repeats or jumps can prevent playback. Check file options,
  rollout controls, synchronized track lengths, voice mapping and bar times.

## App updates, offline and calendar

- **Old app or no install option.** Use HTTPS or localhost and a production
  build. Check the manifest, JavaScript response at `/sw.js`, active worker
  and browser support. Finish saving online, close all tabs and installed
  windows, then reopen online. Try a clean browser profile. Clearing site
  data is a last resort that removes local downloads and unsynced work.
- **Unavailable offline.** Use the same browser profile, account and origin.
  Check **Profile → Offline mode**, device storage, download status and clock.
  Open the piece online before travelling. Renew offline access online at
  least every 30 days. Browser eviction, private browsing and account changes
  can remove access sooner. Only saved material is available offline.
  Administration and server writes require a connection.
- **Calendar missing or stale.** Active members can subscribe under **Profile**.
  Guests cannot. Subscribe to the current address instead of importing a
  static file. Check event time, audience, account status and the calendar
  app's refresh interval. Only future entries appear. Check for an extra
  host password wall. A revoked URL returns 404. Regenerate a leaked link
  and remove old calendar copies. See [calendar behavior](../architecture/calendar-subscriptions.md).
- **Timeouts, quota or billing alerts.** Inspect database, egress, storage,
  function duration, CPU, SMTP, bandwidth and project status. Pause bulk
  jobs, test a smaller file and review [usage and plan limits](MAINTENANCE.md)
  before changing service levels.

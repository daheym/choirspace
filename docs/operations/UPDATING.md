# Update an installation

[Deutsch](UPDATING.de.md) · [Changelog](../../CHANGELOG.md) · [Backup and restore](BACKUP_RESTORE.md)

Keep a record of the deployed Git commit, database migration versions,
provider settings and the revision that produced each backup. Check for
updates on a schedule you own. The application does not contact a release
server or update itself.

## Review a candidate

Use a clean checkout of your private copy. The [installation guide](../installation/SELF_HOSTING.md)
names the original repository `upstream` and your operator repository
`origin`. Verify both with `git remote -v`. Keep the current deployment
unchanged while reviewing. Substitute a reviewed commit ID for `NEW_COMMIT`.

```sh
git status --short
git fetch upstream main
git log --oneline HEAD..upstream/main
git diff --stat HEAD NEW_COMMIT
git diff HEAD NEW_COMMIT -- CHANGELOG.md package.json pnpm-lock.yaml .env.example supabase .github
git switch -c review-choirspace-update
git merge --no-ff --no-commit NEW_COMMIT
```

Start from a clean branch at the deployed version. Resolve conflicts deliberately
or use `git merge --abort` while a merge is pending. Read the actual diff,
including changes to scripts run during installation. Check license and
notice changes, provider requirements, new variables, URL or template changes
and the order of application and schema updates. Preserve operator settings
and the calendar key. Do not copy upstream credentials. Keep branding in
choir settings, legal contacts in configuration and code customizations in
small separate commits. Keep local schema changes in new dated migrations.

## Test and release

1. Use a separate test environment with [synthetic data](../development/LOCAL_DEVELOPMENT.md).
   Test a fresh installation and an upgrade from the current revision. On the
   local test project run `pnpm install --frozen-lockfile`, `pnpm db:migrate`,
   `pnpm setup:check`, `pnpm db:verify` and the [quality checks](../development/TESTING.md)
   for the candidate. Start the production build. Exercise the
   [owner and singer workflow](../installation/FIRST_OWNER.md#test-a-rehearsal).
2. Commit and review the tested merge on a protected branch. Check that the
   staging host has no production credentials. Arrange a [maintenance window](MAINTENANCE.md#read-only-maintenance-window),
   verify a [restorable backup](BACKUP_RESTORE.md) and stop competing deploys
   and workers. A push to a Vercel production branch may deploy immediately.
3. For hosted schema changes, designate one operator. Check the target against
   Supabase Connect, the configured reference and `supabase/.temp/project-ref`.
   Use [the linked workstation](../installation/SUPABASE.md). Keep the two original migrations. This candidate adds five in timestamp order
   through 20261225000000. Apply only pending files. Back up the database,
   objects and calendar key first. Pause writes and coordinate activity
   cleanup before the completion backfill. Already purged marks cannot be
   reconstructed. Review older audio replacements and rebuild offsets if needed.
   Use recovery tools from the matching schema revision for older backups.
   Never change a migration already applied elsewhere.

   ```sh
   pnpm run test:db-history
   pnpm exec supabase migration list --linked
   pnpm exec supabase db push --linked --dry-run
   ```

   Compare each proposed migration with the release notes. The dry run is a
   list of pending changes. Stop on missing, reordered or unexplained versions.
   When approved, apply only the reviewed additions.

   ```sh
   pnpm exec supabase db push --linked
   pnpm exec supabase migration list --linked
   pnpm db:verify
   ```

4. Follow the version's compatibility instructions. In general, apply additive,
   backward-compatible schema changes first. Delay removals until old clients
   and builds no longer depend on them. Coordinate breaking changes during
   downtime. Deploy the reviewed revision with the [matching configuration](../installation/VERCEL.md).
   Check the commit, permissions, cron status, bucket access and site origin.
5. Follow the maintenance exit steps. Test invitation and recovery with a
   controlled inbox, an ordinary member's access, upload, calendar and mixer.
   Have a previously installed PWA reconnect, finish syncing, close all windows
   and reopen online. Confirm the new version and recheck saved music offline.
   Record the outcome and the first verified post-update backup.

## Recover from failure

- **Build or app failure.** Stop promotion. If the previous version still
  supports the database and settings, restore its traffic or redeploy that
  commit with current verified values. [Vercel Instant Rollback](https://vercel.com/docs/instant-rollback)
  can serve an older build with its original settings. Check old credentials
  and write freeze first. It leaves the database and Storage untouched.
- **Migration failure.** Keep writes closed. Compare actual schema and
  [migration history](https://supabase.com/docs/guides/deployment/database-migrations).
  Some earlier files may already have succeeded. Find the first failing
  operation, reproduce it on a copy, review a forward fix and verify again.
  Never reset a live database, mark an unexecuted migration as applied or
  disable RLS. If safe forward recovery is impossible, restore a verified
  [matching database and files](BACKUP_RESTORE.md) to a separate project.
- **Client failure.** Keep any unsynced work. Review [cached versions](TROUBLESHOOTING.md)
  before asking members to clear site data. Notify members of any lost interval.

## Dependency and schema maintenance

Update dependencies separately on a review branch. Verify Node and pnpm
compatibility, read advisories and upstream release notes, update exact
versions and the lockfile together, audit install scripts and run `pnpm audit`.
Rebuild the [license catalog](../../THIRD_PARTY_NOTICES.md) and test from a
fresh [frozen install](https://pnpm.io/cli/install). Review audio, fonts,
workers, PWA cache changes and native libraries explicitly. Follow
[CONTRIBUTING](../../CONTRIBUTING.md) for new migrations and regression checks.

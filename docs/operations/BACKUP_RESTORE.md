# Back up and recover a choir

[Deutsch](BACKUP_RESTORE.de.md) · [Maintenance window](MAINTENANCE.md#read-only-maintenance-window) · [Upgrades](UPDATING.md)

**A database backup alone cannot restore the choir's music.** Record how much
recent work the choir can afford to lose and how long recovery can take.
Choose the frequency and retention accordingly. Keep several encrypted
generations in separate locations. Arrange a second trusted custodian.
Practice restoring to a new, isolated project before relying on any backup.

## What to keep

| Part | What you get | What you must arrange |
|---|---|---|
| PostgreSQL | `database.dump` in custom format, `database.list` and `roles.sql` without role passwords. The dump may contain password hashes, sessions, tokens, private notes and member information. | Preserve the code revision, migration history and role/extension requirements. Protect all files as secrets. |
| Storage | By default the script downloads standard bucket listings and bytes. `storage/objects.ndjson` maps original keys to hashed local filenames. | Verify counts and sizes. Supabase [database backups](https://supabase.com/docs/guides/platform/backups) can retain object metadata without the actual bytes. Keep files for the same recovery point. |
| Auth | A full logical export includes readable Auth rows. Their usability depends on compatible provider versions and privileges. | Preserve user IDs and identity links. Recreate Auth settings, templates, redirects, SMTP, rate limits and provider-specific credentials. Plan session revocation and new setup links. |
| Secrets and operations | The archive manifest records tool versions and integrity data. | Separately secure environment values, especially `CALENDAR_SUBSCRIPTION_ENCRYPTION_KEY`, provider account recovery, DNS, settings, job state, spending controls, CI configuration and encryption keys. Reissue project-specific keys on a new project. |
| Devices | Server data at the backup point only. | Offline-only changes, saved media on devices and third-party calendar copies require separate handling. |

## Create a consistent archive

1. Use the same reviewed version as the running application. Install Node 24,
   the pinned dependencies and PostgreSQL 17 client tools (`pg_dump`,
   `pg_dumpall`, `pg_restore`) for a version 17 server. Use the same or a
   compatible newer minor release. Set [workstation variables](../configuration/ENVIRONMENT.md#workstation-only)
   and check `pnpm setup:check` and `pnpm db:verify`. Use the direct connection
   or session pooler on port 5432 with verified TLS for hosted backups.
2. Choose a **private, encrypted, absolute directory outside the checkout**.
   The script does not encrypt. Restrict its parent directory and OS permissions
   first, including Windows ACLs. Allow space for the database, uncompressed
   objects, an independent copy and a restore. Check egress costs.
3. Replace `PROJECT_REF` with your exact reference and paths with absolute
   paths. For a local practice run use `local` in place of `PROJECT_REF`
   with the running stack and its own `.env.local`. The dry run prints the
   resolved target and destination. It does not check all access rights.

   ```sh
   pnpm db:backup -- --project PROJECT_REF --output "/private/backups" --dry-run
   ```

4. Compare the host, port and Storage origin with the intended project. Follow
   the [maintenance window](MAINTENANCE.md#read-only-maintenance-window).
   Quiesce Auth changes, uploads, scheduled writers, old deployments and
   privileged jobs. PostgreSQL, role capture and Storage reads are separate.
   A write during the copy can make the archive inconsistent.

   ```sh
   pnpm db:backup -- --project PROJECT_REF --output "/private/backups"
   ```

5. A successful run validates the dump with `pg_restore`, finishes the
   downloads and renames a unique `.partial` directory. Keep an incomplete
   directory private. Investigate failures and create a fresh archive.
   A deliberate `--skip-storage` backup requires `--allow-database-only` at
   verification and cannot be used with the recovery tools below.

## Verify and protect the result

Use the **completed subdirectory** printed by the command in place of
`/private/backups/ARCHIVE`. Check its time, source, three bucket names, object
count and total bytes against the original. For a simple source count, run
`select bucket_id, count(*) from storage.objects group by bucket_id` as the
operator. Investigate any discrepancy before reopening writes.

```sh
pnpm db:verify-backup -- --archive "/private/backups/ARCHIVE"
```

Record the printed lowercase manifest SHA-256 separately in a protected
inventory with the application version, backup time, location and last drill.
A digest kept alongside an altered archive cannot establish authenticity.
Copy the archive to independent encrypted storage. Verify that copy with the
original digest, substituting it for `DIGEST`. Re-enable paused services when
safe. Never post an archive, SQL, manifest or private logs in an issue.

```sh
pnpm db:verify-backup -- --archive "/private/backups/ARCHIVE" --manifest-sha256 DIGEST
```

## Recover the database and identities

Keep the original project intact. Capture its current state if possible.
Choose a point before the incident. Stop and isolate writers, redirect mail to
a controlled test sink and disable external delivery and cleanup in recovery.
Only restore trusted archives. [PostgreSQL warns](https://www.postgresql.org/docs/17/app-pgrestore.html)
that restoration can execute code chosen by the source database.

**Provider-assisted recovery.** Prefer a new project restored from a supported
snapshot when available. Review [Supabase recovery options](https://supabase.com/docs/guides/platform/backups)
and the [Supabase migration guide](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore).
Follow the procedure for your actual backup format. The CLI's plain SQL
exports and this tool's custom archive use different readers. Check the
migration ledger, Auth triggers, role ownership, grants, Storage policies and
jobs separately. If provider-managed object rows exist, use a supported file
transfer or provider-assisted reconciliation. Do not mix that path with an
empty-bucket import or edit `storage.objects` by hand.

**Selective logical recovery.** If the independent archive is your recovery
source, have a PostgreSQL operator prepare a matching, isolated Supabase
project. Apply the [same migrations](../installation/SUPABASE.md) to an empty
project. Check `pnpm db:verify -- --empty`. Leave out first-owner setup and
keep the app closed. With the original trusted manifest digest, prepare a
new private list and a new private SQL file for review. The SQL includes
personal data. Run these commands in a directory with restrictive permissions.

```sh
pnpm db:restore-plan -- --archive "/private/backups/ARCHIVE" --manifest-sha256 DIGEST --output "/private/recovery/data.list"
pg_restore --data-only --no-owner --no-acl --use-list "/private/recovery/data.list" --file "/private/recovery/review.sql" "/private/backups/ARCHIVE/database.dump"
```

Neither command connects to a database. The list selects the 60 application
tables, `auth.users`, `auth.identities` and the janitor event sequence. It
intentionally excludes sessions, provider DDL, roles, buckets and object
metadata. It cannot certify column compatibility or recover additional
authentication factors.

1. Compare the dump and destination versions, columns, Auth provider layout
   and migration history. Inspect the selected COPY statements and sequence.
   Never import the entire SQL or `roles.sql` blindly into managed Postgres.
2. Work with a qualified administrator and the provider on a **transactional
   data-only load**. Keep the original UUIDs. Reconcile only the new singleton
   rows in `public.choir`, `public.organization_settings` and
   `private.storage_historical_migration_gate` with their archived versions.
   Plan for circular foreign keys and Auth triggers. Use a provider-approved
   import procedure. Never turn off RLS, grant API access or change global
   trigger settings to force an import.
3. Before commit check all foreign keys, active owner, memberships, profiles,
   Auth identities, sequence position and row counts. Roll back on mismatch.
   If your hosting privileges cannot support the load, use managed recovery.
   This release deliberately leaves execution of database restores to the
   database operator. Keep protected review files only as long as needed.

## Restore Storage bytes to a new project

Use a **separate checkout configured exclusively for the destination**.
Set its new API keys, database URI, site URL and expected project reference.
Restore the original calendar key securely. Use three empty buckets with the
original policies and limits. Confirm the archive's origin independently.
Substitute the old and new references. The initial command makes no writes.

```sh
pnpm setup:check
pnpm db:verify
pnpm db:restore-storage -- --archive "/private/backups/ARCHIVE" --manifest-sha256 DIGEST --source OLD_REF --project NEW_REF
```

After comparing the destination and file counts, repeat the last command
with `--apply-to-new-project`. The script uploads at the original keys without
overwriting, reads every file back and compares its size and SHA-256. For an
interrupted import run the dry run with `--resume` first. Existing files must
match exactly. Only then add the apply flag again. Extra files or changed
bytes stop the process. Local tests require two different local API ports
and `local` in place of each reference.

Object IDs, owner metadata, cache settings and timestamps may change. The
tool restores content and MIME types, up to 100 MiB per object and subject
to bucket and plan limits. It uses [standard uploads](https://supabase.com/docs/guides/storage/uploads/standard-uploads).
For recurring large-transfer failures use the provider's assisted or
resumable transfer process. Verify the resulting bytes and access again.

## Before reopening

- Confirm the code revision and restore planned job states. Run `pnpm db:verify`.
  Compare member and media counts. Check for broken bindings and files missing
  from storage. Verify private files as a singer, an excluded account and a
  signed-out browser.
- Reconfigure [Auth](../installation/EMAIL.md), [hosting](../installation/VERCEL.md)
  and the [operator environment](../configuration/ENVIRONMENT.md). Invalidate
  old sessions, reset exposed secrets, check pending invitations and verify
  the owner and member sign-in paths. Review queued deletions before enabling
  any external worker. Avoid sending old notifications.
- Check logo, scores, recordings, Voice Mixer, calendar subscriptions, a
  reversible edit, PWA update and a new backup. Switch traffic only after
  acceptance. Keep the former system read-only, document any lost interval,
  record recovery time and notify affected people as appropriate.

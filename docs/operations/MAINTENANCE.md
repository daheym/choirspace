# Routine maintenance

[Deutsch](MAINTENANCE.de.md) · [Updates](UPDATING.md) · [Backups](BACKUP_RESTORE.md)

Give two trusted people access to recovery instructions. Protect provider accounts with multifactor authentication, restrict access to backup keys and remove access when a volunteer leaves. Check that the choir retains access to its domain, email delivery, repository, database and deployment even without an individual volunteer's accounts.

## Monthly checks

- Review owners, administrators, invitations, guest expiry and disabled accounts. Keep an active owner. Test login, email recovery and a protected file with a dedicated test identity after changes.
- Check Auth delivery failures, rejected logins, database and Storage usage, traffic, execution time, bandwidth, mail and plan limits. Review [Supabase usage](https://supabase.com/docs/guides/platform/manage-your-usage) and [Vercel usage](https://vercel.com/docs/limits). Review provider costs before raising limits. Repeated media downloads can dominate egress.
- Check the age of the last verified backup, including files. Rehearse a restore in a separate project. Review dependency and provider security updates. Record the deployed Git revision and migration versions.
- Check that the public contact information, data retention rules and rights for each score and recording still apply. Tell members how to remove saved local copies from shared devices.

## Scheduled jobs

The initial migration registers three database jobs using pg_cron. Check the schedules and most recent results in the operator's own project. Do not copy secret-bearing logs into issues.

```sql
select j.jobname, j.schedule, j.active, last_run.status, last_run.end_time
from cron.job j
left join lateral (
  select status, end_time from cron.job_run_details
  where jobid = j.jobid order by start_time desc limit 1
) last_run on true
where j.jobname in ('cleanup-member-resource-activity',
  'reconcile-orphaned-auth-identities', 'practice-assignment-retention-cleanup');
```

| Job | Schedule in the database scheduler's time zone | Purpose |
| --- | --- | --- |
| `cleanup-member-resource-activity` | Daily at 01:00 | `private.cleanup_user_resource_activity()` removes item activity last seen more than 30 days ago. Assignment completion survives this job. |
| `reconcile-orphaned-auth-identities` | Daily at 02:00 | Queues identity evaluations. An evaluation alone does not delete a login. |
| `practice-assignment-retention-cleanup` | Hourly at minute 35 | Deletes up to 1,000 expired assignments and their activity and completion records per run. Requires a deletion window for that ensemble. Includes inactive assignments. Pieces and files stay in place. |

Review sustained failures, long-running work and unexpected growth. Check pg_cron permissions and the migration ledger before retrying. Do not run two copies of a maintenance task. The [Supabase Cron guide](https://supabase.com/docs/guides/cron) describes monitoring. Outside workers are optional and have separate permissions. No hosted worker runs from this repository's CI.

Cancelled invitations need a separate retention decision. PostgreSQL provides `private.redact_cancelled_invitation_pii(interval)` with a default of 30 days for the database operator. It removes recipient details from eligible cancelled invitations. It is unscheduled. Review retention, backups and the function definition before running it.

## Optional cleanup workers

Without external jobs, eligible identities may stay queued and unused files can continue to incur storage charges. Decide how to handle deletion requests and retention before accepting member data.

1. Rehearse on an isolated project with synthetic content. Use a protected, single-instance job runner on the matching application revision with Node 24, pinned dependencies and the [worker environment](../configuration/ENVIRONMENT.md#separate-maintenance-host). Inject the server key, URL, expected reference and separately confirmed `CHOIRSPACE_WORKER_PROJECT_REF` into the process. Do not rely on dotenv loading. Keep delete flags false and `STORAGE_JANITOR_MODE=dry-run`. The following commands make live reads.

   ```sh
   node scripts/run-global-auth-identity-deletion-remote.mjs --dry-run
   node scripts/run-storage-janitor-remote.mjs --mode dry-run
   ```

2. Review aggregate counts, errors, project identity and missing references. Stop if anything is unexplained. The Storage scan refuses incomplete or unknown state. Its bounds include 10,000 objects, directories or references. Do not bypass these limits. For observation only, set `STORAGE_JANITOR_MODE=observe` and use `--mode observe`. This can record observation metadata.
3. Before allowing deletion, verify backups, retention requirements and approval for that installation. For **one bounded Auth deletion run**, set `GLOBAL_AUTH_IDENTITY_DELETION_ENABLED=true` and replace `--dry-run` with `--execute --limit=1`. The worker claims and rechecks eligibility. Auth deletion can permanently remove access.
4. For **one Storage cleanup run**, set `STORAGE_JANITOR_MODE=delete`, `STORAGE_JANITOR_DELETE_ENABLED=true` and `STORAGE_JANITOR_BATCH_SIZE=1`. Request `--mode delete`. Only eligible tracked cleanup candidates can be removed. Unbound orphan observations alone never authorize deletion.
5. Turn the gates off afterwards. If you choose repeated operation, use your own restricted scheduler, prevent overlap, alert on failures, monitor queue age and keep aggregate results private. Pause it for backups and upgrades. Review account deletion and file removal separately. A database job reporting success does not prove that the external work finished.

## Read-only maintenance window

1. Notify members. Stop optional workers and suspend changes by other operators. Check that a recent backup is restorable. Set `CHOIRSPACE_WRITE_FREEZE=1` in the affected environment and redeploy. Verify the maintenance notice, rejected writes and blocked sign-in in a new browser session. Keep the freeze on any replacement or rollback build while maintenance is in progress.
2. Check for an already-running upload, background task or request. The application switch cannot stop direct Supabase API/Auth access, operator SQL, service-role scripts, SQL schedules or writes through an older deployment. Restrict other entry points and pause relevant schedules in the provider if the operation requires a consistent snapshot. Record each job's original state first. Never disable RLS.
3. Wait for in-flight work to finish. Allow at least five continuous quiet minutes as a practical observation window and verify that no writers remain. Time alone cannot establish consistency. Keep any previous deployment inaccessible for writes.
4. Follow the [update](UPDATING.md) or [restore](BACKUP_RESTORE.md) procedure. Verify schema, buckets and application reads. Restore the original job states before running `pnpm db:verify`. If a check fails, keep the application frozen and resolve the failure before reopening.
5. Set `CHOIRSPACE_WRITE_FREEZE=0` and deploy the verified version. Test sign-in, a reversible edit, playback, a fresh PWA launch and member access. Restart authorized workers. Close the window and record the result.

## Changing credentials, mail or domains

Create replacement provider keys in the correct project and update only the consumers that need them. Rebuild and deploy with the new public and server settings. Verify login, uploads and calendar access. Revoke the old credentials. For an exposed key, revoke immediately and investigate the access window. Change database passwords separately in operator tools and update encrypted recovery records. For an ordinary rotation, plan to revoke old calendar subscriptions and create replacements. Check the [calendar key procedure](../architecture/calendar-subscriptions.md) before rotating it.

For a new mail provider, verify the sender domain, SPF and DKIM, review bounce and rate limits, replace SMTP credentials in Supabase Auth and test both invitation and recovery with a controlled mailbox. Check spam handling. Review [email configuration](../installation/EMAIL.md) after every change.

For a new domain, verify TLS and ownership, set the exact site and redirect URLs in Auth, update `NEXT_PUBLIC_SITE_URL` and legal links, then rebuild and test. Retire old redirect entries after pending links expire. Reissue invitations if needed. Members must sign in on the new origin, update calendar subscriptions, reinstall the PWA and save offline files again. Remove old site data only after saving any unsynced work. Keep control of the former domain until old links and cached copies are no longer in use.

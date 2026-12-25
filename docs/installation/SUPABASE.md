# Supabase for a new installation

[Deutsch](SUPABASE.de.md) · [Installation](SELF_HOSTING.md) · [Configuration](../configuration/ENVIRONMENT.md)

This page is for a **new, empty, dedicated hosted project**. A local
[Docker rehearsal](../development/LOCAL_DEVELOPMENT.md) needs no CLI login
or project link. For an existing installation use [Updating](../operations/UPDATING.md).

## Create the project

1. Use a Supabase organization you control. Choose a [region](https://supabase.com/docs/guides/platform/regions)
   near your members and application compute, subject to your data-location
   requirements. Check costs, pause behavior, backup retention and recovery
   options. Use PostgreSQL **17**, the major version tested locally. If
   another major is offered, verify it in an isolated project before use.
2. Save the database password in a secret manager. Record the project
   reference and Project URL from that project. Keep the Data API enabled
   for the `public` schema. Keep `private` out of the exposed schemas.
   Retain Supabase's managed Auth, Storage, extensions and API roles.
   Disable public account creation immediately. See [Email and Auth](EMAIL.md).
3. Leave the project empty. Do not manually create a bucket, table,
   account or policy. In particular, do not invite the owner in the dashboard.
   A pre-existing application, user, bucket or private schema can prevent
   initialization. Verify that Cron is available. The migration requests
   `pg_cron` and `pgcrypto`. See [Supabase Cron](https://supabase.com/docs/guides/cron).

## Apply the reviewed migrations

Use the pinned CLI in the repository after `pnpm install --frozen-lockfile`.
From the private hosted checkout, replace `PROJECT_REF` with your 20-character
reference. Run commands individually. Authenticate interactively and use
the database password prompt. Never paste passwords into command arguments.

```sh
pnpm exec supabase login
pnpm exec supabase link --project-ref PROJECT_REF
pnpm exec supabase migration list --linked
pnpm exec supabase db push --linked --dry-run
```

Read the displayed target and versions before proceeding. Check the linked
project ref in `supabase/.temp/project-ref` against the dashboard. Check all seven migrations from
`20261223084618_choirspace.sql` through `20261225000000_ongoing_events.sql`. Expect no earlier remote migration
history. Stop if anything differs. The [CLI dry run](https://supabase.com/docs/reference/cli/supabase-db-push)
lists pending changes. It does not execute or validate all SQL against your host.

```sh
pnpm exec supabase db push --linked
pnpm exec supabase migration list --linked
```

Confirm the two local and remote versions agree. Do not use reset, repair,
seed, an old dump or an automatic retry against a populated project. If
installation fails, check the exact applied history and
[troubleshooting](../operations/TROUBLESHOOTING.md) before further writes.

### What gets installed

- One technical choir with neutral display name **Choirspace**. Its fixed ID
  keeps existing internal links stable. There are no users, ensembles, music,
  invitations or demo records. Use the app to change names.
- The application tables in `public` and `private`, indexes, constraints,
  row-level security, functions, grants and Auth integration triggers.
  The second migration constrains the owner lock to the one choir row for
  PostgREST sessions. It preserves the last-owner invariant.
- Nine scoped, non-login function owners use `BYPASSRLS` and explicit grants.
  The database administrator needs role creation and grant privileges. Do
  not grant these roles to people or API roles. Never disable RLS to solve
  an installation error. See [Supabase roles](https://supabase.com/docs/guides/database/postgres/roles),
  [PostgreSQL role attributes](https://www.postgresql.org/docs/17/sql-createrole.html)
  and [Data API permissions](https://supabase.com/docs/guides/api/securing-your-api).
- Three scheduled jobs for activity cleanup, Auth orphan evaluation and
  practice retention. Review [operations](../operations/MAINTENANCE.md)
  before inviting people. External deletion jobs are separate and off.
- The following buckets and policies. Verify them in Storage and with
  `pnpm db:verify`. Leave bucket names unchanged.

| Bucket | Visibility | Configured cap | Contents |
|---|---|---:|---|
| `choir-files` | Private | 50 MiB | Scores, practice material, audio and learning resources |
| `concert-recordings` | Private | 100 MiB | Concert audio and video |
| `organization-branding` | Public | 2 MiB | Choir logo only, processed to WebP |

The smallest applicable limit wins. For example, the MusicXML upload has a
separate 2 MiB limit. Set the project-wide file limit for the material you
plan to use. Supabase Free has a [50 MB global maximum](https://supabase.com/docs/guides/storage/uploads/file-limits),
so the 100 MiB bucket definition cannot make a 100 MiB upload work there.
Verify bucket creation and practical payload sizes on the selected plan.
Use the app to upload private files. It reserves paths and tracks references.
Copying files into a bucket manually bypasses this lifecycle.

## Connect the operator workstation

1. Copy [.env.example](../../.env.example) to `.env.local` in the hosted
   checkout. Use `Copy-Item -LiteralPath .env.example -Destination .env.local`
   in PowerShell or `cp .env.example .env.local` in a POSIX shell **only when
   the destination is absent**. Set the stable HTTPS site origin, project URL,
   project reference, publishable key and secret key. Use **API Keys** from
   this project. The server secret goes in `SUPABASE_SERVICE_ROLE_KEY` only.
   Set your public operator details. Review the [configuration reference](../configuration/ENVIRONMENT.md).
2. Run `pnpm setup:key` once. It appends the calendar key privately. Preserve
   that value for the lifetime of the installation. Use the same key on the
   web host. Protect both dotenv files with local user-only file permissions.
3. In a separate ignored file `.env.setup`, set `CHOIRSPACE_SETUP_DATABASE_URL`
   to the PostgreSQL URI from **Connect**. Use only a direct connection
   (`db.PROJECT_REF.supabase.co`, username `postgres`) or the session pooler
   (provider host ending in `.pooler.supabase.com`, username `postgres.PROJECT_REF`).
   Use port `5432`, database `postgres`, no query or fragment. Percent-encode
   reserved characters in the password. The direct host may require IPv6.
   The session pooler works on IPv4. Transaction pooling is unsuitable.
   See [Supabase connection options](https://supabase.com/docs/guides/database/connecting-to-postgres).
4. Connection checks verify TLS. If necessary download the project database
   CA certificate through Supabase and set `CHOIRSPACE_DB_CA_FILE` to its
   trusted absolute path. Never turn certificate verification off. Keep
   `.env.setup`, the DB password, CLI token and CA file off Vercel.

```sh
pnpm setup:check
pnpm db:verify -- --empty
```

Expect seven migrations, 60 RLS-protected tables, 126 reviewed privileged
functions available to authenticated callers, and confirmation of emptiness.
The check also verifies key permissions, triggers, buckets and jobs. If your
operator sees missing grants, investigate the failed migration. Do not expose
additional tables. The verification reads the database. Test actual Auth,
mail and file access separately after [SMTP setup](EMAIL.md) and
[web deployment](VERCEL.md).

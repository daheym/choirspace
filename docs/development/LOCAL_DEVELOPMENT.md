# Local installation

[Deutsch](LOCAL_DEVELOPMENT.de.md) · [Hosted installation](../installation/SELF_HOSTING.md) · [Test suites](TESTING.md)

This is a full rehearsal with a real Supabase stack and a local inbox. Use
synthetic data on a trusted workstation. Docker may expose published ports on
more interfaces than loopback. Keep them behind a firewall. Do not expose
Mailpit or a local database to a network.

## Prepare a fresh copy

Use the [source and tool instructions](../installation/SELF_HOSTING.md#2-obtain-and-check-the-source).
Start Docker with Linux containers. Leave ports 29510–29517 and 3000 free.
The local project ID is `choirspace-local`. The project is shared by checkouts
using that ID on the same Docker engine. Use a fresh Docker engine or separate
VM for an independent rehearsal. Never remove someone else's containers.
Allow space for the first image pulls. No Supabase login or remote project is
needed for this procedure.

Run commands at the repository root. Start with no dotenv files apart from
`.env.example`. Clear any inherited app, Vercel, PostgreSQL, worker and
Supabase settings from this shell. If another project uses `localhost:3000`,
use a new browser profile to avoid its service worker and cookies.

```sh
node --version
pnpm --version
docker version
pnpm install --frozen-lockfile
pnpm db:start
pnpm db:migrate
pnpm setup:local
pnpm setup:check
pnpm db:verify -- --empty
```

`db:start` initializes the local services, including Auth, PostgreSQL 17,
Storage and Mailpit. `db:migrate` applies outstanding local migrations. On a
fresh start the CLI may already have applied them. A second run should find
nothing pending. No seed data is required. `setup:local` discovers the
matching project and writes a private `.env.local` with local keys and a
random calendar key. It refuses to overwrite a file. The operator details
warning is expected for a test. Keep this file and the data together.

For a new local project only, `pnpm db:bootstrap` runs the five commands
from `db:start` through the empty check in order. Use either that shortcut
or the individual steps. The empty check should report seven migrations, 60 protected application tables,
126 authenticated security-definer functions and no accounts or content for
version 1.0.0. If the check reports existing data, confirm the Docker engine
and project identity. Do not delete the data to make the check pass.

## Start the application

For an installation rehearsal, build and run the actual production output.

```sh
pnpm build
pnpm test:client-artifacts
pnpm exec next start --hostname 127.0.0.1 --port 3000
```

Keep the server running. Use **http://localhost:3000** in the browser so that
the origin matches the local Auth redirect settings. In another terminal at
the same revision and directory, run the following command once.

```sh
pnpm setup:owner -- --email owner@example.invalid --name "Director"
```

Open [local Mailpit](http://127.0.0.1:29514) on this workstation. Complete
[first use](../installation/FIRST_OWNER.md), including a second local address
such as `member@example.invalid`. Check the email origin and use two separate
browser profiles for owner and member. Local invitations and recovery should
never reach external email. Keep links, recovery codes and screenshots of
inboxes private.

## Develop, stop and restart

- For development use `pnpm dev` with the stack running. It refreshes the
  public and privileged local Supabase settings in the child process. The
  calendar key still comes from `.env.local`. `pnpm dev:configured` trusts
  your configured project and is intended only for separate test setups.
- Stop the server with Ctrl+C before changing mode, building or running the
  browser suite. The development server and production server share build
  files. Service workers and offline checks need a production build.
- `pnpm db:stop` stops this local stack and retains the data. To resume, run
  `pnpm db:start`, `pnpm db:migrate`, `pnpm setup:check` and `pnpm db:verify`.
  Start the application again. Keep the existing calendar key. Do not rerun
  the empty check or create another owner.
- Before a code change, see [Testing](TESTING.md) and
  [Architecture](ARCHITECTURE.md). Fixture writers use separate disposable
  projects. Never apply `supabase/tests` to the installation.
- For a recovery rehearsal, follow [Backup and restore](../operations/BACKUP_RESTORE.md).
  Never transfer this project's local credentials to a web deployment.

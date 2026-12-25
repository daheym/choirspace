# Choirspace

[Deutsch](README.de.md) · [User guide](docs/guide/en/README.md) · [Install for a choir](docs/installation/SELF_HOSTING.md) · [Try it locally](docs/development/LOCAL_DEVELOPMENT.md) · [Changelog](CHANGELOG.md)

Choirspace helps a choir plan rehearsals and give singers the music they
need between rehearsals. A conductor can assign a difficult passage to the
altos, attach the score and practice tracks, and put the next rehearsal on
members' calendars. Singers can listen, slow the passage down and mark the
assignment complete.

This is a **self-hosted, source-available application for permitted
non-commercial use**. It is designed for community, amateur and educational
choirs with someone able to operate a web application. One installation
serves one choir. Ensembles and voice groups share that choir's administration.

![Member Home with a sample assignment and upcoming rehearsal](docs/images/start-en.png)

## What the choir can do

- Invite members, assign roles and manage [ensembles and voice groups](docs/guide/en/members-and-roles.md).
  Set the choir name, short name and public logo.
- Plan rehearsals, concerts and other events. Record attendance after rehearsals,
  publish rehearsal notes and subscribe to a personal calendar feed.
- Organize a music library with PDF scores, annotations, recordings,
  learning resources and MusicXML notation and playback.
- Assign passages, repeat sections and adjust tempo. Use [Voice Mixer](docs/images/voices-en.png) to
  balance separate practice tracks. Administrators can create a map of
  measure timings by tapping along to audio.
- Switch between English and German. Install the progressive web app on
  supported devices and prepare selected material for offline practice.

## Try a local choir

Use an isolated workstation with Git, Node.js **24.x**, **pnpm 11.3.0**
and Docker running Linux containers. Reserve ports 29510–29517 and 3000.
Start with a clean copy, no environment files except `.env.example` and
no existing `choirspace-local` project. Keep local services off public
networks. Read the [local instructions](docs/development/LOCAL_DEVELOPMENT.md)
before reusing a machine.

```sh
git clone --branch main --single-branch https://github.com/daheym/choirspace.git
cd choirspace
pnpm install --frozen-lockfile
pnpm db:bootstrap
pnpm build
pnpm test:client-artifacts
pnpm exec next start --hostname 127.0.0.1 --port 3000
```

Bootstrap starts Supabase, applies the migrations, creates local settings
and checks that the choir is empty. In a second terminal in the same folder
create the first owner using a local test address.

```sh
pnpm setup:owner -- --email owner@example.invalid --name "Director"
```

Open the message in [local Mailpit](http://127.0.0.1:29514), choose a
password and sign in at [localhost](http://localhost:3000). Follow the
[first owner walkthrough](docs/installation/FIRST_OWNER.md) to set up
the choir, invite a singer and test a rehearsal. There is no default
password. The hosted command requires additional project verification.

## Operate your own site

Start with the **[complete self-hosting guide](docs/installation/SELF_HOSTING.md)**.
The stack uses Next.js, TypeScript, React, Supabase PostgreSQL, Auth and
Storage, and a Serwist service worker. The hosted guide uses Vercel, one
new Supabase project and SMTP delivery controlled by the choir. A stable
Vercel URL is sufficient. A custom domain is optional.

| Task | Guide |
| --- | --- |
| Prepare the database, private files and scheduled jobs | [Supabase](docs/installation/SUPABASE.md) |
| Configure invitations, recovery and permitted redirects | [Email](docs/installation/EMAIL.md) |
| Set the site URL, project identity, keys and legal contacts | [Configuration](docs/configuration/ENVIRONMENT.md) · [Example](.env.example) |
| Build, deploy and test the hosted site | [Vercel](docs/installation/VERCEL.md) · [Hosted checks](docs/installation/SELF_HOSTING.md#5-verify-the-hosted-installation) |
| Review changes and keep access working | [Updates](docs/operations/UPDATING.md) · [Maintenance](docs/operations/MAINTENANCE.md) |
| Recover data and resolve problems | [Backup and restore](docs/operations/BACKUP_RESTORE.md) · [Troubleshooting](docs/operations/TROUBLESHOOTING.md) |

Use `pnpm setup:check` to validate the configuration and `pnpm db:verify`
to check the database. Keep server secrets, the calendar encryption key
and workstation database credentials private. Back up files, database,
keys and provider settings separately. Test recovery before inviting members.

**Costs and limits.** Check [hosting eligibility and costs](docs/installation/SELF_HOSTING.md#1-check-suitability-and-costs)
for your organization. Budget for storage, downloads, email, builds,
backups and an optional domain. Free allowances can change. Provider
limits can be lower than the app's upload limits. Test hosted uploads
and email on your own infrastructure.

MusicXML exports vary. Check repeats, timings and notation against the
original score. Offline availability depends on preparation, device space,
session state and browser support. Test audio and offline access on the
actual device before a rehearsal. Keep an alternative way to access the music.

## Responsibility and support

The operator deploys, configures, maintains, secures and backs up the site.
You are responsible for provider accounts, costs, privacy, member notices,
access management, Auth configuration and rights to share scores and
recordings, including offline copies. Review the [security policy](SECURITY.md)
and applicable data protection requirements. The software cannot establish
legal compliance for a choir.

**No individual setup help, managed hosting, guaranteed updates, response
times or technical support are provided.** Bug reports and
[contributions](CONTRIBUTING.md) are welcome. There is no guarantee that
issues or requests will be addressed. See [architecture](docs/development/ARCHITECTURE.md)
and [testing](docs/development/TESTING.md) for development.

## License and credits

Copyright (c) 2026 Daniel Hey

The application, three Sibelius scripts and the MuseScore Python voice
exporter are licensed under the PolyForm Noncommercial License 1.0.0.
https://polyformproject.org/licenses/noncommercial/1.0.0

Daniel Hey intends the app, three Sibelius scripts and the Python voice exporter for amateur
choirs, nonprofit associations, church and school choirs, including
noncommercial self-hosting and improvements. Ordinary dues, a paid director
or occasional concert income alone do not decide the question. Check the
purpose and organisation. The licence expressly permits use by the listed
organisations, including charities and educational institutions, regardless
of funding or resulting obligations.

For commercial professional choirs, paid hosting, resale or white-label
products, ask Daniel Hey via the [project imprint](https://choirspace.de/en/imprint)
for separate permission where the licence does not already allow the use.
These examples explain intent. The [full terms](LICENSE) govern.

The separate [MuseScore measure-map plug-in](public/downloads/musescore-plugins/ChoirspaceExportMeasurePlaybackMap.qml)
uses [GNU GPL version 3 only](public/licenses/GPL-3.0.txt) without PolyForm
restrictions. Its [ZIP](public/downloads/musescore-plugins/ChoirspaceExportMeasurePlaybackMap.zip)
includes source and installation instructions. It exchanges CSV files with Choirspace.
The [FreePats Upright Piano KW bank](lib/practice/upright-kw/README.md) is CC0 1.0 Universal.

Choirspace uses alphaTab, OpenSheetMusicDisplay,
SoundTouchJS, PDF.js and other independent works. Their own terms apply.
See [third-party notices](THIRD_PARTY_NOTICES.md), [asset licenses](ASSET_LICENSES.md),
[dependency inventory](licenses/sbom.cdx.json) and [brand guidance](TRADEMARKS.md).

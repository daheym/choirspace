# Run Choirspace for one choir

For noncommercial hosting and changes, see the [usage examples](../../README.md#license-and-credits)
and [licence](../../LICENSE). Keep `public/licenses/` and `public/alphatab/`
publicly accessible, including the local sources. Hosting providers set their own terms.

[Deutsch](SELF_HOSTING.de.md) · [Overview](../../README.md) · [Troubleshooting](../operations/TROUBLESHOOTING.md)

A conductor can manage members, music and rehearsals in the app. An operator
also needs access to the source repository, hosting, database, mail delivery
and backups. Decide who can recover those accounts if the operator leaves.

Use one private code copy, one Supabase project and one Vercel project per
installation. Every ensemble in a choir shares one administrator boundary.
Give an unrelated choir a separate installation. Keep local, staging and live
data separate. Test first with names, addresses and music you control.

## 1. Check suitability and costs

- Read the [license](../../LICENSE), [third-party notices](../../THIRD_PARTY_NOTICES.md)
  and [security guidance](../../SECURITY.md). Check the choir's right to
  upload, share and store each score, recording and logo on member devices.
- Review data processing, retention, access rules, member notices and the
  locations of your providers. Pick an appropriate region before uploading
  any information. Enable multi-factor authentication on operator accounts.
- Price your expected use. Count members, rehearsal peaks, audio tracks per
  piece, shared recordings, downloads per device, backup traffic, build time
  and invitation volume. An initial download of 30 MB on 50 devices uses
  roughly 1.5 GB before retries, revisions or backups.
- Vercel says Hobby is for personal or non-commercial use under its
  [terms](https://vercel.com/legal/terms). A choir or organization needs to
  check eligibility separately. Compare [Vercel plans](https://vercel.com/pricing)
  and [Supabase plans](https://supabase.com/pricing). Check current egress,
  inactivity, backup and file quotas. Budget separately for SMTP, backup
  storage, monitoring and an optional domain. Free allowances can change.
  Set spending alerts before inviting the choir.

You are responsible for the installation. No managed hosting, individual setup
assistance, guaranteed updates or response times are provided.

## 2. Obtain and check the source

Use Git, a supported Node.js **24.x** patch and **pnpm 11.3.0**. Install pnpm
with `npm install --global pnpm@11.3.0` if needed. The local rehearsal also
requires Docker with Linux containers. For independent backup and recovery
install PostgreSQL 17 tools including `pg_dump`, `pg_dumpall` and `pg_restore`.
Use a normal user account and a private, writable directory.

```sh
git clone --branch main --single-branch https://github.com/daheym/choirspace.git choirspace
cd choirspace
git status --short
git rev-parse HEAD
node --version
pnpm --version
pnpm install --frozen-lockfile
```

Read the [changelog](../../CHANGELOG.md). Record the reviewed commit and use
the same revision on your host and operator workstation. The lockfile belongs
in version control. Do not copy old credentials, build folders or test data.

## 3. Rehearse locally

Follow [Local installation](../development/LOCAL_DEVELOPMENT.md) from a
clean checkout. It includes a real database, local email capture and the
production build. All local mail stays in the test stack. Use the
[first owner walkthrough](FIRST_OWNER.md) to create and exercise a choir.

## 4. Prepare the hosted copy

1. Create a new **empty private** Git repository in an account you control.
   Omit generated files and automatic deployments. In a separate clean clone
   at the reviewed revision, rename the original remote and add your own.
   Replace the example owner and repository before running these commands.

   ```sh
   git remote rename origin upstream
   git remote add origin https://github.com/YOUR-ACCOUNT/YOUR-PRIVATE-REPO.git
   git remote -v
   git push -u origin HEAD:main
   ```

   Verify that only intended operators have access. Require review before
   merging or deploying. Review Actions settings and any integration with
   access to all repositories. Keep private choir files out of Git.
2. Choose a stable HTTPS address. A Vercel production alias is sufficient.
   If its final spelling is unknown, follow the temporary-origin procedure
   in [Vercel](VERCEL.md). Do not send Auth emails yet.
3. [Create Supabase and apply the migrations](SUPABASE.md). Verify the
   database, private buckets, public branding, Auth triggers and scheduled
   jobs. The hosted operator needs a direct or session pooler connection.
4. [Configure Auth and SMTP](EMAIL.md), including all three email templates
   and the redirect allowlist. Public signup must stay closed.
5. [Deploy on Vercel](VERCEL.md) and check the final address, configuration,
   access protection, build output and service worker. Return to the email
   settings if the address changed. Keep test deployments away from live data.
6. [Create the initial owner](FIRST_OWNER.md). Set the choir name, create
   an ensemble and assign voice groups. Invite one test singer whom you
   control, then complete every check below before a wider launch.

## 5. Verify the hosted installation

Local success leaves hosting-specific checks outstanding. Use a new isolated
hosted test installation and test inboxes authorized by the operator.

- [ ] The provider reports a successful Node 24 production build with
      `pnpm run build`. `/login`, `/impressum`, `/datenschutz`, `/sw.js` and
      `/licenses/SOURCES.txt` load over HTTPS. Check browser network and
      server errors without copying tokens, cookies or member information.
- [ ] `pnpm setup:check` and `pnpm db:verify` pass against the same target.
      Verify the database scheduler, Auth signup rejection and bucket
      visibility independently in Supabase.
- [ ] Initial setup, invite, resend before acceptance, sign-in and password
      reset reach the correct origin. Test on a different device from the
      one that requested the link. Inspect delivery delays and spam handling.
- [ ] The owner can manage the choir. The singer sees the correct ensemble
      and group. A signed-out visitor and a singer outside the audience
      cannot read private scores or use admin links.
- [ ] Follow the [music and calendar checks](FIRST_OWNER.md#test-a-rehearsal).
      Test realistic upload sizes, playback, signed-in downloads and offline
      use on the choir's actual browsers and phones.
- [ ] A calendar client can subscribe from outside the browser without a
      Vercel sign-in. Regenerating the link retires the old one.
- [ ] Check the [maintenance jobs](../operations/MAINTENANCE.md), alerting
      and budgets. Test [backup and recovery](../operations/BACKUP_RESTORE.md)
      in a separate environment. Record the results privately.
- [ ] Confirm legal details, privacy disclosures, music rights, retention and
      access reviews. Retire test identities and files. Before using a new
      live project, repeat the initialization and origin checks there.

For subsequent changes follow [Updating](../operations/UPDATING.md). An
operator who needs another choir should start again with new accounts,
credentials, storage and a separate domain or production alias.

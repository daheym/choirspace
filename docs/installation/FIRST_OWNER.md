# Set up the first owner and choir

[Deutsch](FIRST_OWNER.de.md) · [Local installation](../development/LOCAL_DEVELOPMENT.md) · [Hosted installation](SELF_HOSTING.md)

For ongoing use see [choir administration](../guide/en/choir-administration.md)
and give new members the [singer walkthrough](../guide/en/getting-started.md).

## Issue the first password setup message

Work from the reviewed checkout on a private operator workstation. Confirm
the destination and email with the intended owner. The address and display
name may remain in shell history. Keep that history private. Never pass a
password, server key or verification code as an argument.

1. Complete [database setup](SUPABASE.md), [email setup](EMAIL.md) and
   [deployment](VERCEL.md), or start the local installation. Check that the
   site opens, the write freeze is off and signup is closed. Before the
   first account, run `pnpm setup:check` and `pnpm db:verify -- --empty`.
2. **Local only**, run this once if you haven't already done so.

   ```sh
   pnpm setup:owner -- --email owner@example.invalid --name "Director"
   ```

   **Hosted**, use the matching `.env.local` and `.env.setup`. Replace all
   three example arguments. Use the actual project reference and a private
   mailbox the owner controls. Keep the operator database connection off the
   deployment.

   ```sh
   pnpm setup:owner -- --project YOUR_PROJECT_REF --email owner@example.org --name "Choir director"
   ```

3. Open the newest setup message in the owner's inbox. For local testing
   use [Mailpit](http://127.0.0.1:29514). Check the origin, choose **Continue
   securely**, enter a unique password of at least 12 characters twice and
   select **Update password**. Sign in at `/login`. Choose English or German,
   confirm your display name and install the app if offered or **Continue in
   browser**. You can change language later under **Profile → Language**.
4. Open `/app`. Check for **Owner** and **Admin**. The first screen lists
   setup steps while the choir has no ensembles. If access is missing,
   stop and check the address, deployment and project.

The command creates a passwordless initial Auth record marked by the server.
It commits one active owner membership and the linked administrative profile
before requesting a recovery email. A pending owner still needs to set a
password. There is no default password or public owner claim.

**Interrupted setup.** Recheck `pnpm db:verify` without `--empty`. Retry the
same command with the original email. A matching, incomplete creation can
resume. A pending account does not send duplicate mail. If delivery failed,
fix the [sender or redirects](EMAIL.md), wait for the cooldown and append
`--resend`. A completed owner, an unrelated account or conflicting records
stop setup. Never delete users, edit their metadata or grant roles by hand.
For a completed account use **Forgot password?**. Later, use **Owner →
Members** to appoint an administrator or transfer ownership to an active
administrator. Keep an active owner at all times.

## Configure the choir and invite one singer

1. Open **Owner → Choir settings**. Turn on **Enable page controls** and
   confirm. Enter the choir name and short name, then **Save changes**.
   Choose a single-frame PNG, JPEG or WebP up to 2 MiB and 2048 × 2048
   pixels. Select **Save logo** separately and reload. Branding is public.
   Use an image cleared for public display. In a local rehearsal you can
   use [the application icon](../../public/icons/choirspace-icon-192.png).
2. Under **Admin → Ensembles** enter a name such as *Community Voices*
   and choose **Create ensemble**. Open **Ensemble settings**. Use
   **Create voice group** twice, for example for *Soprano* and *Alto*.
   A singing owner or administrator can pick **My participation → My voice
   group → Join ensemble** without changing administrative rights.
3. Choose **Admin → Members → Invite one member**. Enter a name, an address
   you control (`member@example.invalid` locally), role **Member**, the
   active ensemble and *Alto*. With one active ensemble the selection can
   be automatic. Review it and choose **Send invitation**. If the member
   list seems empty, clear participant and status filters.
4. In a **separate browser profile** open the latest invitation. Choose
   **Continue securely → Complete account setup** after entering a new
   password twice. Sign in and finish first use. Check **Profile** for
   the right ensemble, voice group and role. Check that the singer cannot
   open `/app/owner/settings` or manage singers. Sign out and exercise
   **Forgot password?** with a fresh message before continuing.

## Test a rehearsal

This example uses **Ready** for a manual save. Find it under **All (A-Z)**.
For automatic preparation, test **Learning** separately and review the
[status matrix](../guide/en/repertoire.md) and [offline limits](../guide/en/offline-mode.md).
Before publishing concerts check [who can receive the dates](../guide/en/calendar-and-events.md).

Use synthetic material and low volume. The included tones are steady test
signals. Keep private rehearsal files out of demonstration projects.

1. Under **Admin → Pieces → Create piece** give the exercise a title, mark
   it **Ready**, select the ensemble, check **Published for members** and
   save. Under **Files** upload the [test PDF](../../scripts/fixtures/offline-protected-media-fixture.pdf)
   as **Sheet music**, [a tone](../../scripts/fixtures/voice-mixer-440hz.mp3)
   as **Playbacks** and [Short arcs](../../tests/fixtures/musicxml-exporters/short-arcs.musicxml)
   as **MusicXML**. Keep score display and generated playback enabled.
2. Open **Bulk import playbacks → Separate tracks for a voice mixer**. Name
   the set *Two voices*. Add the first tone and [the second tone](../../scripts/fixtures/voice-mixer-660hz.mp3).
   Assign one to each voice. For automatic matching, use copies named
   `Soprano.mp3` and `Alto.mp3`. Choose **Add a Measure Map** and paste
   the lines below before reviewing the assignments. Times are seconds.

   ```csv
   bar,time
   1,0
   2,3
   3,6
   4,9
   END,12
   ```

3. Review both tracks, finish **Import playbacks**, then open the piece as
   the singer. Look for a rendered PDF and interactive notation. Check the
   selected voice, mixer balance, play, pause and generated playback.
4. In the ensemble's **Admin → Rehearsals** create a future rehearsal with
   a location and select the piece under **Add other pieces**. Under **Admin
   → Calendar** create a future workshop visible to members. Check both
   entries in the singer's calendar.
5. Under the ensemble's **Admin → Practice** create an active assignment
   for **Selected voice groups → Alto**. Select the piece, rehearsal and
   *Two voices*. Use **Enter bars** for bars 2 through 3, set **Starting
   tempo (%)** to 80 and select **Also show as a difficult passage**.
   The singer should open it from **Practice** at 0:03–0:09 and 80% tempo.
   Select **I've worked on this** and check for **Done for now**.
6. In **Profile → Calendar subscription** choose **Create calendar link**.
   Treat the address like a password. Test [subscription, replacement and
   revocation](../architecture/calendar-subscriptions.md). A remote calendar
   service cannot fetch a loopback URL. Use a local client for the rehearsal.
7. In an online production build on a private device, open the piece and
   select **Save on this device** or **Keep on this device**. Wait for
   **Saved on this device**. Disconnect, reopen the saved piece and check
   the score, mixer and dates. Reconnect before making changes. Local
   storage may be evicted. Test again on the browsers your choir uses.

![Voice Mixer with the Alto part emphasized](../images/voices-en.png)

Finish the [hosted checks](SELF_HOSTING.md#5-verify-the-hosted-installation)
and a [restore drill](../operations/BACKUP_RESTORE.md) before inviting the choir.

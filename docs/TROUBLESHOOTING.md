# Troubleshooting a change

For everyday use see [member help](guide/en/troubleshooting.md) or
[Hilfe für Chormitglieder](guide/de/troubleshooting.md).

For a running site, see the [operator guide](operations/TROUBLESHOOTING.md)
or [Hilfe für Betreiber](operations/TROUBLESHOOTING.de.md). For new
development environments, start with [local setup](development/LOCAL_DEVELOPMENT.md).

## Database security CI checklist

Use only a local test project. Apply pending changes before checking them.

```sh
pnpm db:migrate
pnpm db:verify
pnpm run test:local-database
pnpm run test:database-types
pnpm run test:db-bootstrap
pnpm run test:setup-installation
pnpm run test:db-replay -- --full --with-auth --with-browser
```

- A history mismatch may mean the wrong local container or revision is
  active. Check the project and file order. Review
  [released migrations](../supabase/tests/released-migrations.json)
  against the checked-in SQL. Preserve each released file. Add corrections
  in a forward migration. Append a new version, filename and SHA-256 of
  LF-normalized SQL to that inventory when preparing the next release.
- Review every new table in one migration. Include explicit grants for
  each role and operation, RLS, policies and any required sequence access.
  Explain tables with no direct Data API access. Do not rely on provider
  defaults or a client-side filter. Keep protection on private tables.
- Review privileged functions for an empty search path, fully qualified
  objects, role ownership, actor and target checks and explicit execute
  grants. Revoke public access. Compare each changed signature with the
  [reviewed list](../supabase/tests/db_advisor_allowlist.json). Document
  every intentional change and add success and denial cases. Check membership
  and ensemble scope in the affected operation.
- Verify indexes cover all columns of each foreign key. Keep reviewed
  exceptions narrowly scoped. Investigate latency with realistic synthetic
  data and the same caller role.
- A trigger that succeeds in direct SQL can still fail through PostgREST.
  Use an explicit row predicate even for an update that locks a singleton.
  Exercise the real invitation, retry and last-owner paths after changing
  membership code.
- A clean install and a populated project answer different questions.
  Run assertions requiring an empty choir before populating fixtures.
  Use the isolated replay command for test writes. The browser stage
  replaces the Next build, so rebuild with your own local configuration
  afterward.

## Auth, browser and audio checks

- A WebKit score check can report one pixel of page movement while
  `scrollIntoView` is still positioning the page. Wait for four stable
  animation frames before measuring the application page. Then scroll
  only the score and check the page position immediately and on each of
  the next four frames. Keep exact equality and verify the transport too.
- If leaving an ensemble offers **Reset order**, the confirmation dialog
  has inherited the voice-group sorting label. Use the shared `buttons.cancel`
  translation for the dialog. Cancel, reload and verify that the same voice
  group is still selected before testing a confirmed departure.
- A short name could stay unchanged when cleared immediately after enabling
  the settings form. A delayed dialog close handler moved focus back to the
  switch before the first keystroke. Restore focus only if the user has
  not selected another control. The choir settings test in
  [the browser suite](../tests/choirspace.spec.ts) checks that the field
  keeps focus and that the edit persists after a reload.
- Keep sign-up closed. For an interrupted invite verify the Auth identity
  before retrying. An unconfirmed identity may need a renewed invitation.
  Check the captured email and continuation route in local Mailpit.
- Use the exact configured origin in your browser. Remove previous local
  site data only after preserving unsynced work. Review capture settings
  before saving a trace. One-time links and session data are sensitive.
- To simulate an offline transition start with an online network interface.
  Check that the selected material and worker are ready before disconnecting.
  If sound fails only offline, verify that the same-origin pitch processor is
  in the service worker cache and matches the installed digest. Never disable
  integrity checks or cache protected media as a workaround.
- An expired PDF link can lead to one automatic authorization attempt.
  A visible retry button used to ignore clicks until that request finished.
  Wait for the worker to control the login page before changing documents.
  Hold the authorization response in the score-loading test and verify the
  loading indicator. The retry button appears after a failed response.
  Repeat with the full browser replay above.
- See [Testing](development/TESTING.md) for browser prerequisites, ports and
  the distinction between simulated and physical device results.

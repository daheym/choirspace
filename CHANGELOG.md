# Changelog

Versions use `MAJOR.MINOR.PATCH`. Group pending changes under **Unreleased**.
For each published version record its date, changes, security notes, required
variables, migration order and recovery constraints. Record the deployed Git
commit separately. Treat an incompatible change in the installation or data
contract as a major change. See [Updating](docs/operations/UPDATING.md).

## Unreleased

- Daniel Hey licenses the app, three Sibelius scripts and the Python
  voice exporter under PolyForm Noncommercial 1.0.0. The independent
  MuseScore QML measure-map plug-in ships under GPL-3.0-only with
  editable source and COPYING. Earlier grants remain intact.
- Score playback now includes a separate CC0 FreePats upright piano.

- Security fixes restrict personal concert feeds to the permitted audience
  and prevent archived repertoire links from granting access again.
  Permanent deletion clears dependent links and protects recordings.
- Assignment completion survives activity cleanup. Wrap-up edits preserve
  existing tasks, require reviewed removals and reject stale previews.
- Automatic offline preparation considers all eligible Learning pieces in
  pages. Interrupted checks preserve the previous selection. Incomplete
  downloads and copies needing access verification have separate messages.
- Audio replacement invalidates old timing and affected mixer validation.
  Upload progress distinguishes transfer from saving. Aligned account
  confirmation, repertoire terms and publication guidance in both languages.
- Offline storage now offers automatic or manual downloads and a persistent
  pause per device and membership. Older opt-outs are respected. Calendar
  subscriptions retain ongoing events until their end.
- Upgrade requires the four forward migrations dated 20261224 followed by
  20261225000000_ongoing_events.sql before the matching application.
  Recovery plans include the assignment completion table. No new environment variables.
  Back up database and Storage together. Review [upgrade and recovery
  considerations](docs/development/PRODUCT_BEHAVIOUR.md#upgrade-and-recovery).

- Added the [English and German user guide](docs/guide/README.md) and a
  [maintainer audit](docs/development/PRODUCT_BEHAVIOUR.md) of product behaviour.

## 1.0.0 — initial self-hosted edition

**Publication pending.** This is the initial version for new installations.
There is no automatic conversion from a different installation or schema.

- One choir per installation, with configurable identity, ensembles, voice
  groups, invitation-only membership and role-based administration.
- Rehearsals, events, attendance, personal calendar feeds, a shared music
  library, PDF annotations, audio practice, Voice Mixer and MusicXML playback.
- English and German interface, installable web app and selected offline
  practice material. External video players require an explicit action.
- A local installation command, operator-only first owner setup and checks
  for configuration, database access and private Storage.
- Independent [operator guides](docs/installation/SELF_HOSTING.md),
  [maintenance procedures](docs/operations/MAINTENANCE.md) and
  [backup and restoration tools](docs/operations/BACKUP_RESTORE.md).

Apply both [initial migrations](supabase/migrations) in order on an empty
project before first use. Configure the [environment](docs/configuration/ENVIRONMENT.md),
Auth templates and redirects before creating the first owner. Preserve
the calendar key and Storage objects separately from database backups.

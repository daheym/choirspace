# Contributing to Choirspace

Bug reports, translations, documentation improvements and focused patches
are welcome. There is no guarantee of review, inclusion or support. For a
security issue, use [private reporting](SECURITY.md).

## Before sending a change

1. Check the current [changelog](CHANGELOG.md). Describe the task, behavior,
   version, browser and a small reproduction. Use fictional names and
   reserved domains. Leave out personal information and operator details.
2. Start a branch from a clean revision. Use the
   [local setup](docs/development/LOCAL_DEVELOPMENT.md) and synthetic data.
   Keep the one-choir model. Avoid site-specific domains, demo accounts,
   remote services and deployment assumptions.
3. Explain any new configuration, privileges, external traffic, schema
   changes, backups or migration order. Keep visible strings in the German
   and English message catalogs. Update both operator guides when behavior
   changes. Describe user-facing changes under **Unreleased**.
4. Follow [Testing](docs/development/TESTING.md). Include the verification
   commands you actually ran and any limitations. Check responsive layouts,
   keyboard interaction and offline transitions when relevant. Share only
   synthetic, carefully reviewed screenshots.

## Keep the user guide current

When a change affects what people see or can do, update the matching
[English](docs/guide/en/README.md) and [German](docs/guide/de/README.md)
articles together. Check defaults, automatic actions, permissions, visibility,
status meanings, retention, offline access, synchronisation, privacy and
available workflows. Explain what happens to existing data and other users,
and how to verify the result. Match both interface catalogues.

Update the relevant evidence and test references in the
[behaviour audit](docs/development/PRODUCT_BEHAVIOUR.md). Keep article names,
navigation and examples aligned. Include new documents in the Git file list
before running `pnpm test:release`. Check the changed journey as a singer
and as its manager using synthetic data.

## Rights and third-party material

Submit only work you are authorized to share under the applicable license.
For original contributions to Choirspace, confirm that you can offer the
work under [PolyForm Noncommercial 1.0.0](LICENSE). Keep other files under
their existing terms, including any modified MPL-covered source. Identify
the source, version, changes and terms of new dependencies, embedded code
and media. Update the [notices](THIRD_PARTY_NOTICES.md) and
[asset register](ASSET_LICENSES.md). Do not submit a choir's scores,
arrangements, audiovisual material, logo or contact information.

## Permissions and data

- Review access in the server action, database, Storage and browser cache.
  Verify both success and denial for the relevant roles. A route parameter,
  client-side filter or hidden button is never an authorization boundary.
- Add a new dated SQL migration. Leave applied files and their reviews
  intact. Document the expected starting version and compatibility with
  the current application. Review every schema, grant, policy, trigger,
  role membership and index affected. Keep provider-owned objects intact.
- Use the [database checklist](docs/TROUBLESHOOTING.md#database-security-ci-checklist)
  before submitting a schema change. Review both clean installation and
  upgrade behavior. Never regenerate an allowlist just to clear a failure.
- Keep offline storage explicit, scoped to the current account and choir
  and safe on logout or account changes. Test loss of connectivity, expired
  sessions, old service workers and interrupted downloads.

Review scripts and workflows before running a contribution. Run untrusted
changes in an isolated environment with no operator credentials, saved
inboxes or local projects. Never use a live choir for tests.

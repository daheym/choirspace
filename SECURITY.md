# Security

## Report a problem privately

For an incident affecting a deployed choir, contact its operator first.
Use the operator's contact details on the installation's legal page. The
project maintainers have no access to independently hosted installations.

For a reproducible software defect, use **Security → Report a vulnerability**
on the [upstream repository](https://github.com/daheym/choirspace) when
available. See [GitHub's private reporting instructions](https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability).
If the button is unavailable, use an established private maintainer channel
or ask for a private contact in a public issue without disclosing any
details. Wait for a private channel before sharing sensitive information.

Give the affected version or commit, component, roles involved, expected and
observed behavior, impact and the smallest reproduction using a local test
installation. Never attach credentials, reset or invitation links, calendar
URLs, cookies, member lists, scores, recordings, private logs, traces or
database copies. Do not test installations without the operator's permission.

Reports are welcome. There is no guaranteed response time, maintenance
schedule, security support period or backport policy. Check the latest
reviewed revision, [changelog](CHANGELOG.md) and provider advisories.

## Protect an installation

- Use an independent database, private repository, deployment, mail account
  and backup location for each choir. Limit administrator access, protect
  provider accounts with multi-factor authentication and plan for turnover.
- Follow the [configuration contract](docs/configuration/ENVIRONMENT.md).
  Keep database credentials on the operator workstation. Never expose a
  privileged key to a browser, a preview, a fork or a client-side log.
  Treat calendar links and signed media URLs as credentials.
- Configure [email and redirect rules](docs/installation/EMAIL.md) before
  provisioning anyone. Keep public signup disabled. Test recovery using a
  controlled account and verify that an ordinary member cannot administer
  the choir or read another ensemble's restricted content.
- Require HTTPS outside local development. Give members guidance for lost
  devices, offline files and shared browsers. Revocation can prevent future
  requests but cannot recall copies already saved on someone else's device.
- Restrict access to local Docker ports, development inboxes and test
  environments. Keep untrusted code away from secrets and backups.
  Rehearse [backup and recovery](docs/operations/BACKUP_RESTORE.md)
  before entering member information.

## If you suspect exposure

1. Restrict affected access immediately. Pause deployments and automated
   workers as appropriate. A read-only application setting alone cannot
   block direct requests to a compromised provider account.
2. Preserve necessary evidence privately. Identify affected credentials,
   accounts, data and copies. Avoid exporting unrelated member information.
3. Revoke affected credentials, sessions and subscriptions at the source.
   Follow the [rotation procedure](docs/operations/MAINTENANCE.md#changing-credentials-mail-or-domains).
   Preserve decryption material needed for recovery in controlled storage.
4. Review account access, permissions, recent changes and backups. Test a
   corrected deployment before reopening it. Assess local notification and
   data protection obligations promptly with appropriate professional help.

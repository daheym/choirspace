# Choirspace 1.0.0 · local release candidate · 25 December 2026

**For controlled installation testing.** Public launch, independent acceptance and operator sign-off remain open. No hosted systems were used for this rehearsal.

[Behaviour and evidence](PRODUCT_BEHAVIOUR.md) · [Local setup](LOCAL_DEVELOPMENT.md) · [Verification](TESTING.md) · [German acceptance](ABNAHME.de.md) · [Smoke test](KURZTEST.de.md)

## Revisions to pair

| Repository | Baseline | Tested implementation |
| --- | --- | --- |
| daheym/choirspace | Original review base `b37e4717d6e33f0cf4ac7dffb32a14a872650cbc`. Local main `9a3bbed30da077d36692ac126476286c0f1b3f82` matched the tree of `1e843cb1cf16ab8a15a06bd892873193564dcaa5`. | `5b6b1a7b377a42d9f5877bfa23d6d941e8510fbd` on feature/release-candidate-finalization |
| daheym/choirspace-website | `470edc9bc5770a0a0a628f6555f9d7bbcd00d768` including the two changes after `dd41b71` | `e5b276d7a5c496f2ca9f74871088f66c92dd0ba2` on feature/documentation-and-release-candidate |

The candidate includes this report. Resolve its application commit with `git log -1 --diff-filter=A --format=%H -- docs/development/RELEASE_CANDIDATE.md`. Its full SHA is both the documentation source revision and the tool revision. The corresponding website commit is the direct pin update after `e5b276d` with that SHA in both guide-lock.json and plugins-manifest.json. Record both checkout hashes together before testing. Run `git log --first-parent --oneline 1e843cb..HEAD` in the app and `git log --oneline 470edc9..HEAD` in the website for the local commit lists.

- App changes cover the ongoing feed, offline controls, first use, storage accuracy, recovery inventory, installation rehearsal, regression tests and bilingual documentation. The integration merge preserved the identical local main and remediation trees.
- Website changes cover the approved Markdown import, static routes, search, source links, paired manifests, local smoke check and screenshot tests. The only new direct dependency is the website build tool markdown-it 15.2.1. Use the locked dependencies. Application dependencies, licences, version and required deployment variables are unchanged.
- The [guide](../guide/README.md) is canonical. See docs/USER_GUIDE.md in the website for local and pinned imports. A prebuilt snapshot requires no GitHub credentials. A fresh import needs local access to that application commit. Publication of source, installation, licence and contribution links requires the matching GitHub revision to be reachable.

## Decisions and upgrade

- **MB16** retains voice-level name sharing. Managing the choir grants broader administrative data access, independently of singing participation. Review the [matrix](PRODUCT_BEHAVIOUR.md#mb16--visibility-matrix) and any names embedded in shared materials.
- **OF11** defaults to automatic Learning downloads, respects legacy opt-outs and stores manual mode and pause per browser, account, organization and membership. Manual updates require action. Access and expiry checks continue. Storage estimates and browser data saver signals have limits. Keep the 2 MiB selection guard. Incomplete pages cannot authorize a purge or extend a grant.
- **CA04** includes ongoing authorized intervals up to the exclusive end. Point events remain through their start. See [calendar semantics](../architecture/calendar-subscriptions.md).
- Follow [Updating](../operations/UPDATING.md). Back up database, objects and calendar key separately before changing anything. Apply only pending migrations in order. From the original two-migration version apply 20261224080000 member visibility, 20261224081000 assignment completion, 20261224082000 review wrap-up, 20261224083000 playback timing and 20261225000000 ongoing events. Verify before enabling new code. Do not edit historical receipts. Earlier activity already removed cannot be backfilled. Recheck concert audiences and playback timings.

## Local verification

Used Node 24.16, pnpm 11.3, npm 11.13, Python 3.11, PostgreSQL 17 and local Docker projects. The [testing guide](TESTING.md) gives the commands. Only synthetic accounts and media were used.

| Area | Evidence |
| --- | --- |
| Fresh checkout | Frozen pnpm install. The local bootstrap, empty check, owner CLI and subsequent verification ran with a distinct Docker project ID to avoid sharing existing volumes. Seven receipts, 60 protected application tables and 126 authenticated security definers. The separate installation suite checked recovery mail, login, ensemble, voice group, invitation acceptance through Mailpit and denied self-promotion. Product journeys used additional disposable fixtures. |
| Database | Nine bootstrap checks and 61 full replay checks passed. Populated upgrade retained completion through cleanup, rejected competing saves and verified deletion. Member API paging, 501 completion marks, storage janitor, MusicXML query contract, generated types, auth, Storage operations and access tests passed. No performance threshold changes. |
| Application | ESLint, TypeScript, release packaging, licences, 2,901 translated keys, 45 core and nine browser commands passed. Production build and configured-secret scan passed. Five Chromium groups cover 54 tests including download preferences, offline recovery, PDF, MusicXML, assignments and practice. Actual Chromium restarts verified settings and encrypted bytes through worker replacement and a cache refresh with synthetic responses. |
| Browsers | Firefox onboarding and WebKit fallback setup exercised with local fixtures. Mobile Chromium and WebKit layout and seek checks passed on rerun after an earlier seek timeout. Windows WebKit lacks AudioContext. MusicXML rendering passed there. Web Audio, Tone and mixer playback still need a supported browser and physical devices. |
| Recovery | Twelve backup tests passed including a disposable PostgreSQL restore. A separate application rehearsal used a verified archive, 62 staged table loads, three identity matches and seven object uploads with digest readback. In a transaction, selected restored Auth, membership, ensemble, repertoire, programme and playback rows passed constraint checks. All seven file references matched bindings and audience scopes. Owner and singer could read seven files and sign seven objects. An unrelated identity saw zero. Without an allowed Storage operation, all object listings returned zero. The application load was rolled back. Provider recovery, operational cutover and recovery times remain open. See [Backup and restore](../operations/BACKUP_RESTORE.md). |
| Website | Clean npm installation. The local check covered compilation, lint, 133 tests, tool verification and 84 generated pages. All 32 localized guide routes, 74 sitemap URLs, five widths from 360 to 1,440 px, screenshots, anchors, keyboard search, history, locale switches, script-free reading, mobile menus, demo controls, 404 handling and five local download checksums were exercised. Nine website and eight application Python checks passed. |

The rehearsal caught a missing completion table in the restore plan, a same-day migration ordering issue, repeated pause feedback, a controlled radio that lagged behind its click, stale browser assertions and a Node-only documentation import error. Each correction is on its integration branch. The desktop and mobile automation provides no evidence of real iPhone or Android behaviour.

## Gates before launch

1. Complete [independent acceptance](ABNAHME.de.md) on an isolated installation, including physical Safari and Android, installed PWA updates, audio interruptions, Bluetooth, offline eviction and access expiry.
2. With separate approval, test real mail and recovery, calendar refresh and daylight saving, supported notation hosts, scheduled maintenance and an end-to-end restore with the chosen provider.
3. Review operator identity, legal and privacy text, redistribution rights, screenshots, attribution and licence terms. Verify anonymous access to the exact application revision and GitHub destinations after publication is authorized. Maintain existing indexing restrictions until launch is explicitly approved.

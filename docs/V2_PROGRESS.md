# Application changes

The independent distribution starts at version 1.0.0. See the [changelog](../CHANGELOG.md) for user-facing releases.

- The first owner can finish password setup by email and start with a short checklist.
- The choir sets its own name, short name and public logo. Closing the confirmation dialog preserves focus in the selected field. Members choose their language individually.
- Administrators can create a measure map from audio on their own device and download the resulting CSV.
- A clean installation creates one choir, with dedicated access policies, empty buckets and scheduled database maintenance.
- The local test runner creates synthetic content only in its own disposable project.
- The MusicXML browser check waits for page positioning to finish, then verifies that scrolling a long score leaves the page and playback controls in place.
- PDF readers see a loading indicator during automatic recovery. If that request fails, they can retry immediately.
- Owners who also sing can join an ensemble and choose their own voice group without changing their role. Cancelling the leave dialog keeps that choice.
- Invitations can continue after an incomplete first attempt. Setup keeps an existing owner and does not claim an unrelated identity.
- Embedded videos load after a member chooses to play one. The interface explains the external connection in English and German.
- A saved mix can change speed offline using the verified, previously cached processor. Practice playback uses eleven piano samples extracted from the Android Open Source Project.
- Operators can verify a backup, inspect its restore plan and test a separate Storage destination before applying a restore.

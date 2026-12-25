# Upright Piano KW

The [CC0 bank](manifest.json) is separate from the [player](../playback-sounds.ts).
Keep the [FreePats credit and archive fingerprint](../../../public/licenses/Upright-KW.txt)
and [CC0 text](../../../public/licenses/CC0-1.0.txt) with installations.

Each record names its original FLAC, inclusive MIDI range and root. The
single soft layer covers all velocities. Gain is already applied to the
inline little-endian PCM. Loop start is inclusive and end is exclusive,
both in frames. The signed cents offset adjusts playback at A4 = 440 Hz.
Each player retains its own velocity, decay and release envelopes.

The normal build needs only the committed files. Next bundles the bank in
content-hashed JavaScript, precached for offline use by Serwist. There is
no separate sample request. The player decodes a root once per audio
context when first used. On update, allow the new worker to install
online before closing the app. If storage is full or the cache has been
evicted, make room and reopen the player online. The worker verifies a
missing bank chunk against the build digest before caching it again.
If storage still refuses the write, playback can continue online.

## Rebuild locally

Download the exact archive from the credit file. In an isolated Python
3.11 environment install numpy==2.4.6 scipy==1.17.1 soundfile==0.14.0
and py7zr==1.1.5. From the repository root run

    python scripts/prepare-piano.py /path/to/UprightPianoKW-SFZ+FLAC-20220221.7z
    node scripts/piano-bank-check.mjs

The [script](../../../scripts/prepare-piano.py) verifies the archive before
extracting it and checks the internal dedication. It selects the quieter
layer for accompaniment, folds stereo to mono, low-pass resamples by two,
balances attacks, eases excessive double decay and crossfades a correlated
sustain segment matched to whole pitch cycles within the
first 1.16 seconds. This replaces the long SFZ loops and one-shot tails.
A fixed rate correction for offsets of at least five cents preserves
natural changes within a note. Review the sound, measurement and hashes
before replacing the bank. Verify the resulting player chunk is present
in the production service worker.

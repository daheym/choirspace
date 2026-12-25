"""Rebuild the bundled bank with Python 3.11. See lib/practice/upright-kw/README.md."""
from hashlib import sha256
import json
from pathlib import Path
import re
import sys
import tempfile

import numpy as np
import py7zr
from scipy.signal import correlate, resample_poly
import soundfile as sf
from base64 import b64encode


APP = Path(__file__).resolve().parents[1]
NAME = "UprightPianoKW-SFZ+FLAC-20220221"
URL = f"https://freepats.zenvoid.org/Piano/UprightPianoKW/{NAME}.7z"
DIGEST = "3a66da3b25a2fd9499d90bcf09f1aee4431825796e249361b48af59b1201e703"
RATE = 22050
# The soft layer has a continuous minor-third grid. Thin the outer octaves.
ROOTS = [24, 30, *range(36, 85, 3), 90, 96, 102, 108]


def tuning(x, note):
    # The second partial is more reliable than the weak bass fundamental.
    expected = 440 * 2 ** ((note - 69) / 12) * (2 if note <= 45 else 1)
    window = x[round(.12 * RATE):round((.95 if note < 77 else .55) * RATE)]
    spectrum = np.abs(np.fft.rfft(window * np.hanning(len(window)), RATE * 16))
    lo, hi = round(expected * 16 * .96), round(expected * 16 * 1.04)
    peak = lo + np.argmax(spectrum[lo:hi])
    left, middle, right = spectrum[peak - 1:peak + 2]
    peak += .5 * (right - left) / (left - 2 * middle + right)
    return float(1200 * np.log2(peak / (16 * expected)))


def sustain(x, note, deviation):
    # Match the end to an earlier stretch of the same recording. Crossfade
    # into the frames immediately preceding loopStart to avoid a boundary click.
    duration = 1.16 if note < 48 else .84 if note < 69 else .55 if note < 90 else .38
    end = min(len(x), round(duration * RATE))
    fade = end // 5
    earliest = end // 4
    # The player supplies the final decay. Ease the drop in recorded level
    # after the attack to avoid multiplying two fast decays on held notes.
    x = x[:end].copy()
    levels = np.array([np.std(v) for v in np.array_split(x, 12)])
    boost = np.clip(.52 * levels[0] / np.maximum(levels, 1e-8), 1, 5)
    boost[:2] = 1
    x *= np.interp(np.arange(end), (np.arange(12) + .5) * end / 12, boost)
    segment = x[earliest:end - fade]
    tail = x[end - fade:end]
    powers = np.cumsum(np.r_[0, segment ** 2])
    similarity = correlate(segment, tail, mode="valid") / np.sqrt(
        powers[fade:] - powers[:-fade] + 1e-14)
    # A short periodic loop can detune even a correctly pitched attack.
    # Limit candidates to whole cycles at the measured pitch.
    frequency = 440 * 2 ** ((note - 69 + deviation / 100) / 12)
    lags = np.arange(end - earliest - fade, fade - 1, -1)
    cycles = lags * frequency / RATE
    error = np.abs(1200 * np.log2(np.rint(cycles) / cycles))
    candidates = similarity[:len(lags)]
    match = earliest + int(np.argmax(np.where(error < 2, candidates, -np.inf)))
    assert error[match - earliest] < 2
    mix = .5 - .5 * np.cos(np.linspace(0, np.pi, fade))
    output = x[:end].copy()
    output[-fade:] = tail * (1 - mix) + x[match:match + fade] * mix
    return output, match + fade


def build(directory):
    mapping = (directory / "UprightPianoKW-20220221.sfz").read_text(encoding="utf-8")
    files = {int(note): path for note, path in re.findall(
        r"pitch_keycenter=(\d+)[^<>]+?sample=(samples/\S+vL\.flac)", mapping)}
    bank = dict(instrument="FreePats Upright Piano KW", version="2022-02-21/1",
                license="CC0-1.0", source=URL, sourceSha256=DIGEST,
                format="mono PCM16LE base64", sampleRate=RATE, samples=[])
    low = 0
    for i, note in enumerate(ROOTS):
        path = files[note]
        frames, rate = sf.read(directory / path)
        assert rate == 44100 and frames.shape[1] == 2
        x = resample_poly(frames.mean(axis=1), 1, 2)
        deviation = tuning(x, note)
        # Keep small acoustic offsets. Correct larger stretch with one constant rate.
        correction = round(-deviation, 1) if abs(deviation) >= 5 else 0
        wave, start = sustain(x, note, deviation)
        # Balance the opening half second with peak headroom before velocity scaling.
        gain = min(.26 / np.sqrt(np.mean(wave[:RATE // 2] ** 2)), .98 / np.max(abs(wave)))
        pcm = np.rint(wave * gain * 32767).astype("<i2").tobytes()
        high = (note + ROOTS[i + 1]) // 2 if i + 1 < len(ROOTS) else 127
        bank["samples"].append(dict(file=path, rootNote=note, minNote=low, maxNote=high,
                                    measuredCents=round(deviation, 2), pitchCorrection=correction,
                                    appliedGain=round(float(gain), 5), loopStart=start, loopEnd=len(wave),
                                    sha256=sha256(pcm).hexdigest(), pcm16=b64encode(pcm).decode("ascii")))
        low = high + 1
    return json.dumps(bank, indent=2).encode() + b"\n"


def main(archive):
    if sha256(archive.read_bytes()).hexdigest() != DIGEST:
        raise SystemExit("Expected the pinned FreePats archive from " + URL)
    with tempfile.TemporaryDirectory() as tmp:
        with py7zr.SevenZipFile(archive) as source:
            source.extractall(tmp)
        root = Path(tmp) / NAME
        assert "Creative Commons CC0" in (root / "readme.txt").read_text(encoding="utf-8")
        assert (root / "cc0.txt").read_bytes() == (APP / "public/licenses/CC0-1.0.txt").read_bytes()
        (APP / "lib/practice/upright-kw/manifest.json").write_bytes(build(root))


if __name__ == "__main__":
    main(Path(sys.argv[1]))

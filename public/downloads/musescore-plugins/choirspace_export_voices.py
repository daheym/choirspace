#!/usr/bin/env python3
"""
Choirspace — Export Voice Practice Audio from a MuseScore score.

Produces one audio file per voice (soloed, with accompaniment kept audible)
plus a full mix, from a MuseScore 4 .mscz file — the same kind of output
set as the Choirspace Sibelius plug-in "Batch Export Voice With Piano
Audio", but for MuseScore users.

WHY THIS IS A SCRIPT, NOT A MUSESCORE PLUGIN
MuseScore's QML plugin API exposes `channel.mute`, but as of MuseScore
Studio 4.7.4 that property is inert for audio purposes: setting it live does
not even show up in MuseScore's own Mixer panel, and baking the old
<mute>1</mute> tag into a saved .mscx is silently dropped on load — it is
not part of the current score format. MU4 moved per-instrument mixer state
(volume, balance, aux sends) into a separate audiosettings.json bundled
inside the .mscz, which the plugin API does not expose at all. So there is
no way to do this from inside a QML plugin.

What DOES work, verified against a real SATB + piano test score: patch a
copy of the .mscz's audiosettings.json to drive every non-wanted
instrument's `volumeDb` down to silence, then export that copy through
MuseScore's own command-line renderer (`MuseScore4.exe -o out.wav in.mscz`
/ `mscore -o ...` on macOS/Linux). This script automates exactly that:
unzip -> patch audiosettings.json -> re-zip -> shell out to the MuseScore
executable -> clean up. It never touches your original file.

REQUIREMENTS
  - Python 3.8+ (standard library only — no pip install needed).
  - MuseScore Studio 4 installed. The script tries to find the executable
    automatically; pass --musescore-path if it can't.
  - Save the mixer settings in Studio 4 first. --list reads the score, not
    the mixer. Each solo needs a distinct instrument ID and one matching
    mixer track. Check the IDs and listen to each solo before sharing.

USAGE
  # See what parts/instruments the script found before exporting anything:
  python choirspace_export_voices.py --input "My Score.mscz" --list

  # Export a full mix plus one practice file per voice (auto-detects a
  # piano/keyboard-like part as accompaniment and keeps it audible in every
  # voice's solo):
  python choirspace_export_voices.py --input "My Score.mscz" \
      --output-dir "./choirspace-export" --formats wav,mp3

  # Override accompaniment/voice detection explicitly, using the
  # instrumentIds shown by --list:
  python choirspace_export_voices.py --input "My Score.mscz" \
      --output-dir "./choirspace-export" \
      --accompaniment piano --voices soprano,alto,tenor,bass

Copyright (c) 2026 Daniel Hey
Licensed under the PolyForm Noncommercial License 1.0.0.
https://polyformproject.org/licenses/noncommercial/1.0.0
"""

from __future__ import annotations

import argparse
import io
import json
import os
import platform
import re
import shutil
import stat
import subprocess
import sys
import tempfile
import time
import xml.etree.ElementTree as ET
import zipfile
from dataclasses import dataclass, field
from pathlib import Path

DEFAULT_MUTE_DB = -200.0
ACCOMPANIMENT_PATTERN = re.compile(
    r"piano|klavier|keyboard|organ|orgel|accompaniment|begleitung|akkompagnement",
    re.IGNORECASE,
)
NON_INSTRUMENT_IDS = {"metronome"}  # click track etc. — never touched

MAX_ARCHIVE_BYTES = 16 * 1024 * 1024
MAX_EXPANDED_BYTES = 64 * 1024 * 1024
MAX_ENTRY_BYTES = 8 * 1024 * 1024
MAX_ARCHIVE_ENTRIES = 128
MAX_INSTRUMENTS = 32
MAX_VOICES = 16
MAX_OUTPUT_BYTES = 256 * 1024 * 1024
ALLOWED_FORMATS = {"wav", "mp3", "flac", "ogg"}
ALLOWED_ENTRY_SUFFIXES = {".mscx", ".json", ".xml", ".png", ".jpg", ".jpeg", ".svg", ".webp", ".ttf", ".otf", ".txt", ".mss"}


@dataclass
class ExportBudget:
    deadline: float = field(default_factory=lambda: time.monotonic() + 600)
    processed_bytes: int = 0
    output_bytes: int = 0

    def check(self, processed: int = 0) -> None:
        self.processed_bytes += processed
        if time.monotonic() >= self.deadline or self.processed_bytes > 512 * 1024 * 1024:
            raise RuntimeError("Score export exceeded its total time or work budget")


def safe_extract(input_path: Path, extract_dir: Path, budget: ExportBudget) -> None:
    budget.check()
    if input_path.stat().st_size > MAX_ARCHIVE_BYTES:
        raise RuntimeError("Score archive exceeds 16 MiB")
    root = extract_dir.resolve()
    root.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(input_path) as archive:
        entries = archive.infolist()
        if len(entries) > MAX_ARCHIVE_ENTRIES:
            raise RuntimeError("Score archive contains too many entries")
        total = 0
        names: set[str] = set()
        for entry in entries:
            name = entry.filename.rstrip("/")
            segments = name.split("/")
            mode = stat.S_IFMT(entry.external_attr >> 16)
            if (entry.orig_filename != entry.filename or not name or len(name) > 240 or "\\" in name or ":" in name
                    or any(part in {"", ".", ".."} or part.endswith((".", " ")) for part in segments)
                    or any(re.match(r"^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)", part, re.IGNORECASE) for part in segments)
                    or any(ord(char) < 32 for char in name) or entry.flag_bits & 1
                    or mode not in {0, stat.S_IFREG, stat.S_IFDIR}
                    or entry.compress_type not in {zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED}
                    or name.casefold() in names):
                raise RuntimeError("Score archive contains an unsafe entry")
            names.add(name.casefold())
            if not entry.is_dir() and Path(name).suffix.lower() not in ALLOWED_ENTRY_SUFFIXES:
                raise RuntimeError("Score archive contains an unsupported entry")
            total += entry.file_size
            if (entry.file_size > MAX_ENTRY_BYTES or total > MAX_EXPANDED_BYTES
                    or entry.file_size > max(1, entry.compress_size) * 200):
                raise RuntimeError("Score archive exceeds its expansion budget")
        # Validate every header before writing the first byte. Never extractall.
        expanded = 0
        for entry in entries:
            budget.check()
            destination = (root / entry.filename).resolve()
            destination.relative_to(root)
            if entry.is_dir():
                destination.mkdir(parents=True, exist_ok=True)
                continue
            destination.parent.mkdir(parents=True, exist_ok=True)
            size = 0
            with archive.open(entry) as source, destination.open("xb") as output:
                while True:
                    chunk = source.read(64 * 1024)
                    if not chunk:
                        break
                    size += len(chunk)
                    expanded += len(chunk)
                    budget.check(len(chunk))
                    if size > min(entry.file_size, MAX_ENTRY_BYTES) or expanded > MAX_EXPANDED_BYTES:
                        raise RuntimeError("Score archive exceeds its streamed expansion budget")
                    output.write(chunk)
        scores = [entry.filename for entry in entries if entry.filename.lower().endswith(".mscx")]
        if len(scores) != 1 or "/" in scores[0]:
            raise RuntimeError("Score archive must contain exactly one top-level .mscx")
        for entry in entries:
            if Path(entry.filename).suffix.lower() in {".mscx", ".xml", ".svg"}:
                budget.check()
                parse_score_xml((root / entry.filename).read_bytes())


def parse_score_xml(source: bytes) -> ET.Element:
    if len(source) > MAX_ENTRY_BYTES:
        raise RuntimeError("Score XML exceeds its byte budget")
    # Reject DTDs/entities before ElementTree, including UTF-16 encodings.
    if b"\x00" in source or re.search(br"<!\s*(?:DOCTYPE|ENTITY)\b", source, re.IGNORECASE):
        raise RuntimeError("Score XML declarations are unsupported")
    depth = nodes = 0
    root = None
    for event, element in ET.iterparse(io.BytesIO(source), events=("start", "end")):
        if event == "start":
            if root is None:
                root = element
            depth += 1
            nodes += 1
            if depth > 64 or nodes > 100_000:
                raise RuntimeError("Score XML exceeds its structure budget")
        else:
            depth -= 1
    if root is None:
        raise RuntimeError("Score XML is empty")
    return root


# ==========================================================================
# Score inspection
# ==========================================================================


@dataclass
class InstrumentInfo:
    part_id: str
    instrument_id: str
    display_name: str


@dataclass
class ScoreInfo:
    mscx_name: str
    instruments: list[InstrumentInfo] = field(default_factory=list)


def find_mscx(extract_dir: Path) -> Path:
    candidates = list(extract_dir.glob("*.mscx"))
    if not candidates:
        raise RuntimeError("No .mscx file found inside the .mscz archive — is this a valid MuseScore file?")
    return candidates[0]


def read_score_info(extract_dir: Path) -> ScoreInfo:
    mscx_path = find_mscx(extract_dir)
    root = parse_score_xml(mscx_path.read_bytes())

    instruments: list[InstrumentInfo] = []
    for part in root.iter("Part"):
        part_id = part.get("id", "")
        part_track_name_el = part.find("trackName")
        part_track_name = (part_track_name_el.text or "").strip() if part_track_name_el is not None else ""

        for instrument in part.findall("Instrument"):
            instrument_id = instrument.get("id", "")
            long_name_el = instrument.find("longName")
            inst_track_name_el = instrument.find("trackName")
            long_name = (long_name_el.text or "").strip() if long_name_el is not None else ""
            inst_track_name = (inst_track_name_el.text or "").strip() if inst_track_name_el is not None else ""

            display_name = long_name or inst_track_name or part_track_name or instrument_id or f"part_{part_id}"
            instruments.append(InstrumentInfo(part_id=part_id, instrument_id=instrument_id, display_name=display_name))
            if len(instruments) > MAX_INSTRUMENTS or len(display_name) > 240 or len(instrument_id) > 240:
                raise RuntimeError("Score exceeds the instrument or label budget")

    return ScoreInfo(mscx_name=mscx_path.name, instruments=instruments)


def is_accompaniment(instrument: InstrumentInfo) -> bool:
    return bool(ACCOMPANIMENT_PATTERN.search(instrument.instrument_id) or ACCOMPANIMENT_PATTERN.search(instrument.display_name))


def sanitize_file_name(name: str) -> str:
    text = re.sub(r'[\\/:*?"<>|]+', "_", name)
    text = re.sub(r"\s+", "_", text)
    text = re.sub(r"_+", "_", text).strip("_")
    return text.strip("_.")[:100] or "part"


# ==========================================================================
# MuseScore executable discovery
# ==========================================================================


def find_musescore_executable() -> str | None:
    candidates: list[str] = []
    system = platform.system()

    for name in ("mscore", "mscore4portable", "MuseScore4", "musescore4", "MuseScore4.exe"):
        found = shutil.which(name)
        if found:
            candidates.append(found)

    if system == "Windows":
        for drive in ("C", "D", "E"):
            candidates.append(f"{drive}:/Program Files/MuseScore/bin/MuseScore4.exe")
            candidates.append(f"{drive}:/Program Files/MuseScore 4/bin/MuseScore4.exe")
            candidates.append(f"{drive}:/Program Files (x86)/MuseScore 4/bin/MuseScore4.exe")
    elif system == "Darwin":
        candidates.append("/Applications/MuseScore 4.app/Contents/MacOS/mscore")
    else:
        candidates.append("/usr/bin/mscore4portable")
        candidates.append("/usr/bin/musescore4")

    for candidate in candidates:
        if candidate and Path(candidate).is_file():
            return candidate
    return None


# ==========================================================================
# Building a muted copy of the .mscz
# ==========================================================================


def make_zip(src_dir: Path, dest_zip: Path, budget: ExportBudget) -> None:
    if dest_zip.exists():
        dest_zip.unlink()
    with zipfile.ZipFile(dest_zip, "w", zipfile.ZIP_DEFLATED) as zf:
        for path in src_dir.rglob("*"):
            if path.is_file():
                budget.check(path.stat().st_size)
                zf.write(path, path.relative_to(src_dir))


def read_mixer_settings(directory: Path, required_ids: set[str]) -> dict:
    settings_path = directory / "audiosettings.json"
    if not settings_path.is_file():
        raise RuntimeError("Missing mixer settings (audiosettings.json). Save a copy in MuseScore Studio 4.")
    with settings_path.open("r", encoding="utf-8") as f:
        settings = json.load(f)
    tracks = settings.get("tracks") if isinstance(settings, dict) else None
    if not isinstance(tracks, list) or not tracks or len(tracks) > 64:
        raise RuntimeError("Expected 1–64 saved mixer tracks. Check the mixer and save a new copy in MuseScore Studio 4.")
    if any(not isinstance(track, dict) or not isinstance(track.get("instrumentId"), str)
           or not isinstance(track.get("out", {}), dict) for track in tracks):
        raise RuntimeError("Invalid mixer track. Check the mixer and save a new copy in MuseScore Studio 4.")
    if "" in required_ids or not required_ids.issubset({track["instrumentId"] for track in tracks}):
        raise RuntimeError("Selected parts have no matching mixer track. Check instrument IDs and save the score again.")
    return settings


def build_variant(
    base_extract_dir: Path,
    work_dir: Path,
    keep_instrument_ids: set[str],
    mute_db: float,
    dest_mscz: Path,
    budget: ExportBudget,
) -> None:
    """Copies the extracted score, silences every instrument not in
    keep_instrument_ids by driving its audiosettings.json volumeDb down,
    and re-zips it into dest_mscz."""
    if work_dir.exists():
        shutil.rmtree(work_dir)
    budget.check(sum(p.stat().st_size for p in base_extract_dir.rglob("*") if p.is_file()))
    shutil.copytree(base_extract_dir, work_dir)

    settings_path = work_dir / "audiosettings.json"
    settings = read_mixer_settings(work_dir, keep_instrument_ids)
    for track in settings["tracks"]:
        instrument_id = track.get("instrumentId")
        if instrument_id in NON_INSTRUMENT_IDS:
            continue
        if instrument_id not in keep_instrument_ids:
            track.setdefault("out", {})["volumeDb"] = mute_db

    with settings_path.open("w", encoding="utf-8") as f:
        json.dump(settings, f, indent=2)

    make_zip(work_dir, dest_mscz, budget)


# ==========================================================================
# Export
# ==========================================================================


@dataclass
class ExportResult:
    label: str
    path: Path
    ok: bool
    note: str = ""


def run_musescore_export(musescore_path: str, mscz_path: Path, out_path: Path, bitrate: int | None, budget: ExportBudget) -> tuple[bool, str]:
    cmd = [musescore_path, "-o", str(out_path)]
    if bitrate and out_path.suffix.lower() == ".mp3":
        cmd = [musescore_path, "-b", str(bitrate), "-o", str(out_path)]
    cmd.append(str(mscz_path))

    budget.check()
    if out_path.exists():
        out_path.unlink()
    deadline = min(budget.deadline, time.monotonic() + 300)
    try:
        # Discard renderer logs instead of accumulating untrusted output in RAM.
        with subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                              creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0) as proc:
            try:
                while True:
                    budget.check()
                    size = out_path.stat().st_size if out_path.exists() else 0
                    if size > MAX_OUTPUT_BYTES or budget.output_bytes + size > 1024 * 1024 * 1024:
                        raise RuntimeError("Renderer exceeded its output budget")
                    if proc.poll() is not None:
                        break
                    if time.monotonic() >= deadline:
                        raise RuntimeError("MuseScore exceeded its rendering deadline")
                    time.sleep(0.1)
                budget.output_bytes += size
            except BaseException:
                proc.kill()
                proc.wait()
                raise
    except OSError as err:
        return False, f"Could not run MuseScore executable: {err}"

    if not out_path.is_file() or out_path.stat().st_size == 0:
        return False, f"No output file produced (exit code {proc.returncode})."
    return True, ""


def export_all(
    input_path: Path,
    output_dir: Path,
    musescore_path: str,
    formats: list[str],
    voices: list[InstrumentInfo],
    accompaniment: list[InstrumentInfo],
    mute_db: float,
    bitrate: int | None,
    keep_intermediate: bool,
    budget: ExportBudget | None = None,
) -> list[ExportResult]:
    budget = budget or ExportBudget()
    budget.check()
    if not formats or len(formats) > 4 or len(set(formats)) != len(formats) or not set(formats) <= ALLOWED_FORMATS:
        raise RuntimeError("Choose up to four distinct formats: wav, mp3, flac, ogg")
    if len(voices) > MAX_VOICES or len(accompaniment) > MAX_INSTRUMENTS:
        raise RuntimeError("Too many voices selected (maximum 16)")
    output_dir.mkdir(parents=True, exist_ok=True)
    results: list[ExportResult] = []
    accompaniment_ids = {a.instrument_id for a in accompaniment}

    with tempfile.TemporaryDirectory(prefix="choirspace-voice-export-") as tmp:
        tmp_path = Path(tmp)
        base_extract = tmp_path / "base"
        safe_extract(input_path, base_extract, budget)
        read_score_info(base_extract)
        # A part can appear in --list even when the archive has no mixer tracks.
        # Validate before rendering or replacing any previous output.
        if voices:
            solo_ids = {voice.instrument_id for voice in voices}
            settings = read_mixer_settings(base_extract, solo_ids | accompaniment_ids)
            track_ids = [track["instrumentId"] for track in settings["tracks"]]
            if len(solo_ids) != len(voices) or any(track_ids.count(key) != 1 for key in solo_ids):
                raise RuntimeError("The mixer selection is ambiguous. Each solo needs a distinct instrument ID "
                                   "and one matching track. Check --list and the saved mixer.")

        def check_destination(path: Path) -> None:
            if path.exists() and path.samefile(input_path):
                raise RuntimeError("An export would replace the input score. Choose a separate output directory.")

        # A previous --keep-intermediate score can itself be the next input.
        used_names = set()
        names = []
        for voice in voices:
            base_name = sanitize_file_name(voice.display_name)
            safe_name = base_name
            suffix = 2
            while safe_name.casefold() in used_names:
                safe_name = f"{base_name}_{suffix}"
                suffix += 1
            used_names.add(safe_name.casefold())
            names.append(safe_name)
            if keep_intermediate:
                check_destination(output_dir / f"_intermediate_{safe_name}.mscz")
            for fmt in formats:
                check_destination(output_dir / f"{safe_name}_practice.{fmt}")
        for fmt in formats:
            check_destination(output_dir / f"full_mix.{fmt}")
        # Render a validated snapshot; do not reopen the mutable input archive.
        validated_score = tmp_path / "validated.mscz"
        make_zip(base_extract, validated_score, budget)

        # Full mix — export the original file untouched.
        for fmt in formats:
            out_path = output_dir / f"full_mix.{fmt}"
            temporary_output = tmp_path / f"render.{fmt}"
            ok, note = run_musescore_export(musescore_path, validated_score, temporary_output, bitrate, budget)
            if ok:
                shutil.copyfile(temporary_output, out_path)
                temporary_output.unlink()
            results.append(ExportResult("Full mix", out_path, ok, note))

        # One solo export per voice, keeping the voice + accompaniment audible.
        for voice, safe_name in zip(voices, names):
            keep_ids = {voice.instrument_id} | accompaniment_ids
            variant_dir = tmp_path / f"variant_{safe_name}"
            variant_mscz = tmp_path / f"{safe_name}.mscz"
            build_variant(base_extract, variant_dir, keep_ids, mute_db, variant_mscz, budget)

            for fmt in formats:
                out_path = output_dir / f"{safe_name}_practice.{fmt}"
                temporary_output = tmp_path / f"render.{fmt}"
                ok, note = run_musescore_export(musescore_path, variant_mscz, temporary_output, bitrate, budget)
                if ok:
                    shutil.copyfile(temporary_output, out_path)
                    temporary_output.unlink()
                results.append(ExportResult(f"{voice.display_name} practice", out_path, ok, note))

            if keep_intermediate:
                kept_path = output_dir / f"_intermediate_{safe_name}.mscz"
                budget.check(variant_mscz.stat().st_size)
                shutil.copyfile(variant_mscz, kept_path)
            shutil.rmtree(variant_dir)
            variant_mscz.unlink()

    return results


# ==========================================================================
# CLI
# ==========================================================================


def parse_id_list(raw: str | None) -> list[str] | None:
    if raw is None:
        return None
    return [item.strip() for item in raw.split(",") if item.strip()]


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--input", required=True, type=Path, help="Path to the .mscz score to export from.")
    parser.add_argument("--output-dir", type=Path, help="Folder to write exported audio into (created if missing).")
    parser.add_argument("--musescore-path", help="Path to the MuseScore executable. Auto-detected if omitted.")
    parser.add_argument("--formats", default="mp3", help="Comma-separated export formats, e.g. wav,mp3 (default: mp3).")
    parser.add_argument("--accompaniment", help="Comma-separated instrumentIds to keep audible in every voice export (overrides auto-detection).")
    parser.add_argument("--voices", help="Comma-separated instrumentIds to export a solo practice file for (default: every instrument that isn't detected as accompaniment).")
    parser.add_argument("--mute-db", type=float, default=DEFAULT_MUTE_DB, help=f"Volume (dB) applied to muted instruments (default: {DEFAULT_MUTE_DB}).")
    parser.add_argument("--bitrate", type=int, help="MP3 bitrate in kbps, passed to MuseScore's -b flag.")
    parser.add_argument("--keep-intermediate", action="store_true", help="Also save each per-voice intermediate .mscz next to the audio, for inspection.")
    parser.add_argument("--list", action="store_true", help="Print the parts/instruments found and exit without exporting.")
    args = parser.parse_args(argv)
    budget = ExportBudget()

    if not args.input.is_file():
        print(f"error: input file not found: {args.input}", file=sys.stderr)
        return 1

    with tempfile.TemporaryDirectory(prefix="choirspace-voice-list-") as tmp:
        extract_dir = Path(tmp)
        try:
            safe_extract(args.input, extract_dir, budget)
            info = read_score_info(extract_dir)
        except (RuntimeError, ValueError, OSError, zipfile.BadZipFile, ET.ParseError) as err:
            print(f"error: {err}", file=sys.stderr)
            return 1

    if not info.instruments:
        print("error: no instruments/parts found in this score.", file=sys.stderr)
        return 1

    accompaniment_override = parse_id_list(args.accompaniment)
    voice_override = parse_id_list(args.voices)

    if accompaniment_override is not None:
        accompaniment = [i for i in info.instruments if i.instrument_id in accompaniment_override]
    else:
        accompaniment = [i for i in info.instruments if is_accompaniment(i)]

    accompaniment_ids = {a.instrument_id for a in accompaniment}
    if voice_override is not None:
        voices = [i for i in info.instruments if i.instrument_id in voice_override]
    else:
        voices = [i for i in info.instruments if i.instrument_id not in accompaniment_ids]

    print(f"Parts/instruments found in {args.input.name}:")
    for instrument in info.instruments:
        if instrument in accompaniment:
            role = "accompaniment (kept audible in every solo)"
        elif instrument in voices:
            role = "voice (gets its own solo export)"
        else:
            role = "not exported (excluded by --voices/--accompaniment)"
        print(f"  - instrumentId={instrument.instrument_id!r:<20} partId={instrument.part_id:<4} name={instrument.display_name!r:<20} -> {role}")

    if args.list:
        return 0

    if not args.output_dir:
        print("error: --output-dir is required unless --list is given.", file=sys.stderr)
        return 1
    if not voices:
        print("error: no voices selected to export. Use --voices to pick instrumentIds explicitly.", file=sys.stderr)
        return 1

    musescore_path = args.musescore_path or find_musescore_executable()
    if not musescore_path:
        print(
            "error: could not find the MuseScore executable automatically. "
            "Pass --musescore-path \"C:/Program Files/MuseScore/bin/MuseScore4.exe\" (Windows), "
            "\"/Applications/MuseScore 4.app/Contents/MacOS/mscore\" (macOS), or your mscore/musescore4 binary (Linux).",
            file=sys.stderr,
        )
        return 1
    print(f"Using MuseScore executable: {musescore_path}")

    formats = [f.strip().lower() for f in args.formats.split(",") if f.strip()]
    if not formats:
        print("error: --formats produced no valid entries.", file=sys.stderr)
        return 1

    print(f"Accompaniment kept audible: {[a.display_name for a in accompaniment] or '(none)'}")
    print(f"Voices to export: {[v.display_name for v in voices]}")
    print(f"Output directory: {args.output_dir}")
    print("")

    results = export_all(
        input_path=args.input,
        output_dir=args.output_dir,
        musescore_path=musescore_path,
        formats=formats,
        voices=voices,
        accompaniment=accompaniment,
        mute_db=args.mute_db,
        bitrate=args.bitrate,
        keep_intermediate=args.keep_intermediate,
        budget=budget,
    )

    ok_count = sum(1 for r in results if r.ok)
    print("Results:")
    for r in results:
        status = "OK  " if r.ok else "FAIL"
        print(f"  [{status}] {r.label:<28} {r.path}" + (f"  ({r.note})" if r.note else ""))

    print("")
    print(f"{ok_count}/{len(results)} export(s) succeeded.")
    return 0 if ok_count == len(results) else 2


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (RuntimeError, ValueError, OSError, zipfile.BadZipFile, ET.ParseError) as error:
        print(f"error: {error}", file=sys.stderr)
        raise SystemExit(1)

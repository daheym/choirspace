"""Run with --write to recreate the uncompressed source kit, or without arguments to verify."""
from io import BytesIO
from pathlib import Path
import sys
import zipfile


public = Path(__file__).resolve().parents[1] / "public"
base = public / "downloads/musescore-plugins/ChoirspaceExportMeasurePlaybackMap"
license_text = (public / "licenses/GPL-3.0.txt").read_bytes()
source = base.with_suffix(".qml").read_bytes()
readme = """Choirspace Export Measure Playback Map 1.2.0
Copyright (c) 2026 Daniel Hey. GPL-3.0-only. See COPYING.
This editable QML file is the entire source. No warranty.

Copy the QML file into the Plugins folder under Preferences > Folders.
Restart MuseScore Studio 4. Enable Export Measure Playback Map in Manage
plugins, open a score and run the plug-in from Plugins (under Choirspace
if present). Check repeat timings and needs_review rows before importing
the CSV separately into Choirspace.

Die QML-Datei in den Plugin-Ordner unter Einstellungen > Ordner kopieren.
MuseScore Studio 4 neu starten. Export Measure Playback Map unter Plugins
verwalten aktivieren, Partitur öffnen und im Plugin-Menü starten.
Wiederholungen und needs_review vor dem CSV-Import in Choirspace prüfen.
"""
notice = """The plug-in uses QtQuick 2.9, MuseScore 3.0 and FileIO 3.0 at runtime.
No host, Qt library, fonts, scores or recordings are included.
Use a separately installed GPLv3 MuseScore Studio 4. API compatibility
with MuseScore 3 does not imply permission to distribute a combined
work with a GPLv2-only host. Choirspace exchanges CSV files only.
"""
data = BytesIO()
with zipfile.ZipFile(data, "w") as archive:
    for name, body in [(base.name + ".qml", source), ("COPYING", license_text),
                       ("README.txt", readme.encode()), ("NOTICE.txt", notice.encode())]:
        entry = zipfile.ZipInfo(name, (2026, 12, 25, 0, 0, 0))
        entry.create_system = 3
        entry.external_attr = 0o100644 << 16
        archive.writestr(entry, body)

output = base.with_suffix(".zip")
if sys.argv[1:] == ["--write"]:
    output.write_bytes(data.getvalue())
if data.getvalue() != output.read_bytes():
    raise SystemExit("Source kit mismatch. Review and rebuild with --write.")
print("Verified QML, COPYING, instructions and notices.")

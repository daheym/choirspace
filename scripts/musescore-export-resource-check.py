import importlib.util
import json
from pathlib import Path
import stat
import sys
import tempfile
import time
import unittest
from unittest.mock import patch
import zipfile

sys.dont_write_bytecode = True

spec = importlib.util.spec_from_file_location("choirspace_export", Path(__file__).resolve().parents[1] / "public/downloads/musescore-plugins/choirspace_export_voices.py")
helper = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = helper
spec.loader.exec_module(helper)

SCORE = b'<museScore><Score><Part id="1"><Instrument id="soprano"><longName>Soprano</longName></Instrument></Part></Score></museScore>'


class ResourceTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)

    def archive(self, entries, compression=zipfile.ZIP_STORED):
        path = self.root / "score.mscz"
        with zipfile.ZipFile(path, "w", compression) as archive:
            for name, value in entries:
                archive.writestr(name, value)
        return path

    def extract(self, entries, compression=zipfile.ZIP_STORED):
        path = self.archive(entries, compression)
        helper.safe_extract(path, self.root / "extracted", helper.ExportBudget())

    def test_valid_score_and_export(self):
        path = self.archive([("score.mscx", SCORE), ("audiosettings.json", json.dumps({"tracks": [{"instrumentId": "soprano"}]}))])
        helper.safe_extract(path, self.root / "inspected", helper.ExportBudget())
        info = helper.read_score_info(self.root / "inspected")
        self.assertEqual(info.instruments[0].instrument_id, "soprano")
        def render(_exe, score, output, _bitrate, budget):
            budget.check()
            self.assertNotEqual(score, path)
            output.write_bytes(b"audio")
            return True, ""
        with patch.object(helper, "run_musescore_export", render):
            results = helper.export_all(path, self.root / "out", "mock", ["mp3"], info.instruments, [], -200, None, False)
        self.assertEqual(len(results), 2)
        self.assertTrue(all(result.ok and result.path.read_bytes() == b"audio" for result in results))

    def test_solo_requires_matching_mixer_tracks_before_rendering(self):
        voice = helper.InstrumentInfo("1", "soprano", "Soprano")
        for tracks in [[], [{"instrumentId": "alto"}], [None],
                       [{"instrumentId": "soprano", "out": None}]]:
            with self.subTest(tracks=tracks), patch.object(helper, "run_musescore_export", return_value=(False, "unexpected render")) as render:
                path = self.archive([("score.mscx", SCORE), ("audiosettings.json", json.dumps({"tracks": tracks}))])
                with self.assertRaisesRegex(RuntimeError, "mixer"):
                    helper.export_all(path, self.root / "out", "mock", ["wav"], [voice], [], -200, None, False)
                render.assert_not_called()

    def test_solo_names_do_not_overwrite_another_voice(self):
        voices = [helper.InstrumentInfo("1", "soprano", "Choir A"), helper.InstrumentInfo("2", "alto", "Choir/A")]
        tracks = [{"instrumentId": v.instrument_id} for v in voices]
        score = SCORE.replace(b"</Score>", b'<Part id="2"><Instrument id="alto"/></Part></Score>')
        path = self.archive([("score.mscx", score), ("audiosettings.json", json.dumps({"tracks": tracks}))])
        original = path.read_bytes()
        def render(_exe, score, output, _bitrate, budget):
            budget.check()
            with zipfile.ZipFile(score) as archive:
                settings = json.loads(archive.read("audiosettings.json"))
            audible = [t["instrumentId"] for t in settings["tracks"] if t.get("out", {}).get("volumeDb", 0) > -200]
            output.write_text(",".join(audible), encoding="utf-8")
            return True, ""
        with patch.object(helper, "run_musescore_export", render):
            results = helper.export_all(path, self.root / "out", "mock", ["wav"], voices, [], -200, None, False)
        self.assertEqual([r.path.read_text(encoding="utf-8") for r in results], ["soprano,alto", "soprano", "alto"])
        self.assertEqual(path.read_bytes(), original)

    def test_ambiguous_solo_ids_stop_before_rendering(self):
        first = helper.InstrumentInfo("1", "soprano", "Soprano I")
        second = helper.InstrumentInfo("2", "soprano", "Soprano II")
        tracks = [{"instrumentId": "soprano", "partId": v.part_id} for v in (first, second)]
        for voices, rows in [([first, second], tracks[:1]), ([first], tracks)]:
            with self.subTest(voices=voices), patch.object(helper, "run_musescore_export", return_value=(False, "unexpected render")) as render:
                path = self.archive([("score.mscx", SCORE), ("audiosettings.json", json.dumps({"tracks": rows}))])
                with self.assertRaisesRegex(RuntimeError, "ambiguous"):
                    helper.export_all(path, self.root / "out", "mock", ["wav"], voices, [], -200, None, False)
                render.assert_not_called()

    def test_kept_variant_cannot_overwrite_its_input(self):
        voice = helper.InstrumentInfo("1", "soprano", "Soprano")
        path = self.archive([("score.mscx", SCORE), ("audiosettings.json", '{"tracks":[{"instrumentId":"soprano"}]}')])
        path = path.rename(self.root / "_intermediate_Soprano.mscz")
        original = path.read_bytes()
        with patch.object(helper, "run_musescore_export", return_value=(False, "unexpected render")) as render:
            try:
                with self.assertRaisesRegex(RuntimeError, "input score"):
                    helper.export_all(path, self.root, "mock", ["wav"], [voice], [], -200, None, True)
            finally:
                self.assertEqual(original, path.read_bytes())
            render.assert_not_called()

    def test_unsafe_paths_and_special_entries(self):
        for name in ["../escape.mscx", "/escape.mscx", "C:/escape.mscx", "CON.txt", "a/../escape.xml", "x.exe"]:
            with self.subTest(name=name), self.assertRaises(RuntimeError):
                self.extract([(name, b"payload")])
        # Windows ZipInfo normalizes backslashes while writing; patch both names.
        path = self.archive([("a/escape.mscx", b"payload")])
        path.write_bytes(path.read_bytes().replace(b"a/escape.mscx", b"a\\escape.mscx"))
        with self.assertRaises(RuntimeError):
            helper.safe_extract(path, self.root / "extracted", helper.ExportBudget())
        link = zipfile.ZipInfo("link.xml")
        link.create_system = 3
        link.external_attr = (stat.S_IFLNK | 0o777) << 16
        with self.assertRaises(RuntimeError):
            self.extract([(link, b"../target")])

    def test_expansion_ratio(self):
        with self.assertRaisesRegex(RuntimeError, "expansion"):
            self.extract([("score.mscx", b"x" * 100000)], zipfile.ZIP_DEFLATED)

    def test_encrypted_archive(self):
        path = self.archive([("score.mscx", SCORE)])
        data = bytearray(path.read_bytes())
        data[6] |= 1
        central = data.index(b"PK\x01\x02")
        data[central + 8] |= 1
        path.write_bytes(data)
        with self.assertRaisesRegex(RuntimeError, "unsafe"):
            helper.safe_extract(path, self.root / "extracted", helper.ExportBudget())

    def test_count_bytes_and_duplicates(self):
        with self.assertRaisesRegex(RuntimeError, "too many"):
            self.extract([(f"{i}.xml", b"x") for i in range(129)])
        with patch.object(helper, "MAX_ENTRY_BYTES", 4), self.assertRaises(RuntimeError):
            self.extract([("score.mscx", b"12345")])
        with patch.object(helper, "MAX_EXPANDED_BYTES", 4), self.assertRaises(RuntimeError):
            self.extract([("a.xml", b"123"), ("b.xml", b"12")])
        with self.assertRaises(RuntimeError):
            self.extract([("score.mscx", b"x"), ("SCORE.mscx", b"y")])

    def test_xml_and_instrument_limits(self):
        for source in [b'<!DOCTYPE x [<!ENTITY a "boom">]><x/>', b"<x>" * 65 + b"</x>" * 65, b"\x00<x/>"]:
            with self.assertRaises(RuntimeError):
                helper.parse_score_xml(source)
        score = self.root / "score.mscx"
        score.write_text('<museScore><Part>' + '<Instrument id="x"/>' * 33 + '</Part></museScore>')
        with self.assertRaises(RuntimeError):
            helper.read_score_info(self.root)

    def test_operation_and_format_limits(self):
        with self.assertRaises(RuntimeError):
            helper.ExportBudget(deadline=time.monotonic() - 1).check()
        for formats in [["mp3", "mp3"], ["../xml"], []]:
            with self.assertRaises(RuntimeError):
                helper.export_all(self.root / "missing", self.root, "mock", formats, [], [], -200, None, False)

    def test_renderer_output_budget_kills_process(self):
        class Renderer:
            killed = False
            def __enter__(self): return self
            def __exit__(self, *args): pass
            def poll(self): return None
            def kill(self): self.killed = True
            def wait(self): return 1
        renderer = Renderer()
        output = self.root / "audio.mp3"
        def start(*args, **kwargs):
            output.write_bytes(b"12345")
            return renderer
        with patch.object(helper.subprocess, "Popen", start), patch.object(helper, "MAX_OUTPUT_BYTES", 4):
            with self.assertRaisesRegex(RuntimeError, "output budget"):
                helper.run_musescore_export("mock", self.root / "score", output, None, helper.ExportBudget())
        self.assertTrue(renderer.killed)


if __name__ == "__main__":
    unittest.main()

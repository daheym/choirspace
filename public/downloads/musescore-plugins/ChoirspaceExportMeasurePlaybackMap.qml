//=============================================================================
//  Choirspace — Export Measure Playback Map
//
//  MuseScore Studio plugin (MuseScore plugin API 3.0, i.e. MuseScore 3.x and
//  MuseScore Studio 4.x).
//
//  Exports a "measure playback map" as CSV: one row per playback measure
//  event, carrying the start, end and duration (in seconds) of every measure,
//  the internal and displayed measure numbers, a repeat-occurrence counter and
//  the tempo at the measure start. Choirspace uses that map to loop practice
//  by measure number against an uploaded playback recording.
//
//  This is the MuseScore counterpart of the Sibelius ManuScript plug-in
//  "Export Measure Playback Map". It is a rebuild on the MuseScore plugin API,
//  not a line-by-line port: Sibelius hands out a ready-made bar playback order
//  (Score.BarPlaybackOrder) and exact per-bar timings, MuseScore does not.
//
//  The score is only ever read (Cursor walks plus guarded property reads), so
//  running the plugin cannot modify or dirty the score.
//
//  HOW THE TIMELINE IS BUILT
//  Cursor.time is the obvious source, but it returns nothing on MuseScore
//  Studio 4 (verified: every reading is undefined there). So the timeline is
//  built from MuseScore's tempo map instead: the plugin samples Cursor.tempo
//  at every chord/rest position, builds a piecewise-constant tempo curve and
//  integrates it over each measure's tick range. That keeps tempo changes,
//  ritardandi and time signature changes intact. Where Cursor.time does work,
//  it is preferred and the tempo map is only used for the final measure. Both
//  the time and tempo units are calibrated against the score rather than
//  assumed — see calibrateUnits().
//
//  Do not reintroduce rewindToTick() sampling here: parking the cursor on a
//  tick that has no segment (anywhere inside a bar of whole rests) and then
//  reading tick/tempo crashes MuseScore Studio 4 outright. See
//  sampleTempoCurve().
//
//  REPEAT HANDLING
//  MuseScore's plugin Cursor walks the score in *written* order, and no build
//  seen so far honours Cursor.expandRepeat. So the plugin unrolls the repeat
//  structure itself, from the score's own repeat flags:
//    - start/end repeat barlines with their repeat counts  → unrolled
//    - voltas (1st/2nd endings), where the API exposes them → unrolled
//    - D.C./D.S./Fine/Coda jumps, where the API exposes them → unrolled
//  Every one of those depends on a part of the plugin API that is present on
//  some builds and missing on others, so each is feature-probed, the result is
//  reported in the window and console, and anything that could not be verified
//  makes the affected rows needs_review=true. The plugin never silently claims
//  a playback order it could not confirm.
//
//  OUTPUT
//  Exactly one header row, no metadata rows:
//    play_index,internal_measure,external_measure,occurrence,start_seconds,
//    end_seconds,duration_seconds,tempo_bpm,needs_review
//  The CSV is printed to the console (Plugin Creator on MuseScore 3, the
//  MuseScore log on MuseScore Studio 4), shown in the plugin window for
//  copy & paste, and written to a file via FileIO where that works.
//
//  Compatibility note: this file deliberately sticks to plugin properties that
//  exist across MuseScore 3.x and all MuseScore Studio 4.x releases (menuPath,
//  description, version, pluginType, requiresScore). Newer-only properties
//  such as `title` or `categoryCode` are omitted on purpose — an unknown
//  property makes the whole plugin fail to load on older builds. On MuseScore
//  Studio 4 the plugin is listed as "Export Measure Playback Map"; the
//  "Choirspace" grouping in menuPath is used where MuseScore renders plugin
//  submenus.
//
//  Copyright (c) 2026 Daniel Hey
//  SPDX-License-Identifier: GPL-3.0-only
//  This program is free software. You may redistribute and/or modify it
//  under version 3 of the GNU General Public License as published by the
//  Free Software Foundation. It comes WITHOUT ANY WARRANTY, including
//  merchantability or fitness for a particular purpose. See COPYING or
//  the full license at the end of this file and https://www.gnu.org/licenses/gpl-3.0.html
//=============================================================================

import QtQuick 2.9
import MuseScore 3.0
import FileIO 3.0

MuseScore {
    id: plugin

    menuPath: "Plugins.Choirspace.Export Measure Playback Map"
    description: "Exports a measure playback map (CSV) for the Choirspace app: start, end and duration in seconds for every playback measure, with repeats unrolled."
    version: "1.2.0"
    requiresScore: true
    pluginType: "dialog"
    width: 820
    height: 620

    // ------------------------------------------------------------------
    // Constants
    // ------------------------------------------------------------------

    /** Cursor.rewind() mode: rewind to the very start of the score. */
    readonly property int rewindToScoreStart: 0

    /** Safety nets so a malformed score can never spin a walk forever. */
    readonly property int maxMeasures: 100000
    readonly property int maxTempoSamples: 100000
    /** Deliberately modest: a longer playback map than this is a runaway, not a score. */
    readonly property int maxPlaybackEvents: 20000

    readonly property string csvHeader:
        "play_index,internal_measure,external_measure,occurrence,start_seconds,end_seconds,duration_seconds,tempo_bpm,needs_review"

    // ------------------------------------------------------------------
    // Result state (bound by the dialog below)
    // ------------------------------------------------------------------

    property string csvText: ""
    property string statusText: ""
    property string detailText: ""
    property string outputPathText: ""
    property var warningList: []
    property bool failed: false

    FileIO {
        id: outputFile
        source: ""
    }

    // ==================================================================
    // Small guarded helpers
    //
    // The MuseScore plugin API differs between versions and some property
    // reads throw instead of returning undefined, so every access to an
    // optional part of the API goes through these.
    // ==================================================================

    /** Reads obj[name], returning undefined instead of throwing. */
    function readProperty(obj, name) {
        if (obj === null || obj === undefined) {
            return undefined;
        }
        try {
            return obj[name];
        } catch (err) {
            return undefined;
        }
    }

    /** Coerces to a finite number, or null when that is not possible. */
    function finiteNumber(value) {
        if (value === null || value === undefined || value === "") {
            return null;
        }
        var num = Number(value);
        if (isNaN(num) || !isFinite(num)) {
            return null;
        }
        return num;
    }

    /** Reads obj[name] as lower-case text, or "" when unavailable. */
    function readText(obj, name) {
        var value = readProperty(obj, name);
        if (value === null || value === undefined) {
            return "";
        }
        return String(value).toLowerCase().replace(/^\s+|\s+$/g, "");
    }

    /** Rounds to millisecond precision and renders as CSV text ("" for null). */
    function formatSeconds(value) {
        if (value === null) {
            return "";
        }
        return (Math.round(value * 1000) / 1000).toFixed(3);
    }

    /** Rounds a BPM value to hundredths and renders as CSV text ("" for null). */
    function formatTempo(value) {
        if (value === null) {
            return "";
        }
        return String(Math.round(value * 100) / 100);
    }

    /** Quotes a CSV cell only when it actually needs quoting. */
    function csvCell(value) {
        var text = (value === null || value === undefined) ? "" : String(value);
        if (text.indexOf(",") >= 0 || text.indexOf("\"") >= 0
                || text.indexOf("\n") >= 0 || text.indexOf("\r") >= 0) {
            return "\"" + text.replace(/"/g, "\"\"") + "\"";
        }
        return text;
    }

    /** MIDI ticks per quarter note (480 on every current MuseScore build). */
    function ticksPerQuarter() {
        var value = finiteNumber(readProperty(plugin, "division"));
        if (value === null || value <= 0) {
            return 480;
        }
        return value;
    }

    // ==================================================================
    // Reading the written score
    // ==================================================================

    /**
     * Displayed ("external") measure number. MuseScore's Measure.no is the
     * 0-based number used for the printed measure number, so it already
     * accounts for pickup measures and number offsets. Falls back to the
     * internal index when the property is unavailable.
     */
    function displayedMeasureNumber(measure, internalIndex) {
        var no = finiteNumber(readProperty(measure, "no"));
        if (no === null) {
            return String(internalIndex);
        }
        return String(Math.round(no) + 1);
    }

    /** Length of a measure in MIDI ticks, from its actual time signature. */
    function measureTickLength(measure, division) {
        var signature = readProperty(measure, "timesigActual");
        if (signature === undefined || signature === null) {
            signature = readProperty(measure, "timesigNominal");
        }
        var ticks = finiteNumber(readProperty(signature, "ticks"));
        if (ticks !== null && ticks > 0) {
            return ticks;
        }
        var numerator = finiteNumber(readProperty(signature, "numerator"));
        var denominator = finiteNumber(readProperty(signature, "denominator"));
        if (numerator === null || denominator === null || denominator <= 0) {
            return null;
        }
        return division * 4 * numerator / denominator;
    }

    /** Start/end repeat flags, preferring the measure properties. */
    function readRepeatFlags(measure, row, capabilities) {
        var start = readProperty(measure, "repeatStart");
        var end = readProperty(measure, "repeatEnd");

        if (start !== undefined || end !== undefined) {
            capabilities.repeatFlags = true;
            row.repeatStart = (start === true || start === 1);
            row.repeatEnd = (end === true || end === 1);
        } else {
            // Fall back to reading the barlines themselves.
            var barlines = readRepeatBarlines(measure);
            if (barlines !== null) {
                capabilities.repeatBarlines = true;
                row.repeatStart = barlines.start;
                row.repeatEnd = barlines.end;
            }
        }

        var count = finiteNumber(readProperty(measure, "repeatCount"));
        row.repeatCount = (count !== null && count > 1) ? Math.round(count) : 2;
    }

    /**
     * Reads repeat barlines out of a measure's segments. Returns null when the
     * segment/barline API is not readable on this build, so the caller can tell
     * "no repeat here" apart from "could not look".
     */
    function readRepeatBarlines(measure) {
        var segment = readProperty(measure, "firstSegment");
        if (segment === undefined || segment === null) {
            return null;
        }

        // MuseScore's BarLineType bit flags.
        var startRepeat = 4;
        var endRepeat = 8;
        var endStartRepeat = 0x40;

        var result = { start: false, end: false };
        var readable = false;
        var guard = 0;

        while (segment !== null && segment !== undefined && guard < 512) {
            guard++;
            var element = null;
            try {
                element = segment.elementAt(0);
            } catch (err) {
                return readable ? result : null;
            }
            if (element !== null && element !== undefined
                    && String(readProperty(element, "name")) === "BarLine") {
                var barlineType = finiteNumber(readProperty(element, "barlineType"));
                if (barlineType !== null) {
                    readable = true;
                    if (barlineType & (startRepeat | endStartRepeat)) result.start = true;
                    if (barlineType & (endRepeat | endStartRepeat)) result.end = true;
                }
            }
            var nextSegment = readProperty(segment, "nextInMeasure");
            if (nextSegment === undefined) {
                return readable ? result : null;
            }
            segment = nextSegment;
        }

        return readable ? result : null;
    }

    /**
     * MuseScore's Marker labels ("segno", "fine", "coda" for the To-Coda mark,
     * "codab" for the coda section itself). Where the label property is
     * missing, the MarkerType enum is mapped onto the same names.
     */
    function markerLabel(element) {
        var label = readText(element, "label");
        if (label !== "") {
            return label;
        }
        var type = finiteNumber(readProperty(element, "markerType"));
        if (type === null) {
            return "";
        }
        var byType = ["segno", "varsegno", "codab", "varcoda", "codetta", "fine", "coda", ""];
        var index = Math.round(type);
        return (index >= 0 && index < byType.length) ? byType[index] : "";
    }

    /**
     * A jump reduced to the three things playback needs: where it jumps to,
     * where it stops, and where it resumes. Falls back to the JumpType enum
     * when the individual text properties are unavailable.
     */
    function readJump(element) {
        var jumpTo = readText(element, "jumpTo");
        var playUntil = readText(element, "playUntil");
        var continueAt = readText(element, "continueAt");

        if (jumpTo !== "") {
            return { jumpTo: jumpTo, playUntil: playUntil, continueAt: continueAt };
        }

        var type = finiteNumber(readProperty(element, "jumpType"));
        if (type === null) {
            return null;
        }
        var byType = [
            { jumpTo: "start", playUntil: "end",  continueAt: "" },      // D.C.
            { jumpTo: "start", playUntil: "fine", continueAt: "" },      // D.C. al Fine
            { jumpTo: "start", playUntil: "coda", continueAt: "codab" }, // D.C. al Coda
            { jumpTo: "segno", playUntil: "coda", continueAt: "codab" }, // D.S. al Coda
            { jumpTo: "segno", playUntil: "fine", continueAt: "" },      // D.S. al Fine
            { jumpTo: "segno", playUntil: "end",  continueAt: "" }       // D.S.
        ];
        var index = Math.round(type);
        return (index >= 0 && index < byType.length) ? byType[index] : null;
    }

    /** Parses volta ending numbers, from the endings list or the printed text. */
    function readVoltaEndings(element) {
        var endings = readProperty(element, "endings");
        var count = finiteNumber(readProperty(endings, "length"));
        if (count !== null && count > 0) {
            var fromList = [];
            for (var i = 0; i < count; i++) {
                var value = finiteNumber(endings[i]);
                if (value !== null) {
                    fromList.push(Math.round(value));
                }
            }
            if (fromList.length > 0) {
                return fromList;
            }
        }

        // "1." / "1, 2." / "2." — the printed text is the reliable fallback.
        var text = readText(element, "beginText");
        if (text === "") {
            text = readText(element, "text");
        }
        var matches = text.match(/\d+/g);
        if (matches === null) {
            return null;
        }
        var fromText = [];
        for (var m = 0; m < matches.length; m++) {
            fromText.push(Number(matches[m]));
        }
        return fromText.length > 0 ? fromText : null;
    }

    /**
     * Measure-attached elements: jumps, markers and — on builds that expose
     * them here — voltas. Voltas are spanners, so they are collected with
     * their tick range and mapped onto measures afterwards.
     */
    function readMeasureElements(measure, row, capabilities, voltas) {
        var elements = readProperty(measure, "elements");
        var count = finiteNumber(readProperty(elements, "length"));
        if (count === null) {
            return;
        }
        capabilities.measureElements = true;

        for (var i = 0; i < count; i++) {
            var element = elements[i];
            var name = String(readProperty(element, "name"));

            if (name === "Jump") {
                capabilities.jumps = true;
                var jump = readJump(element);
                if (jump !== null) {
                    row.jump = jump;
                } else {
                    capabilities.unreadableJump = true;
                }
            } else if (name === "Marker") {
                var label = markerLabel(element);
                if (label !== "") {
                    row.markers.push(label);
                } else {
                    capabilities.unreadableMarker = true;
                }
            } else if (name === "Volta") {
                collectVolta(element, row.tick, capabilities, voltas);
            }
        }
    }

    /** Records one volta as a tick range plus the passes it is played on. */
    function collectVolta(element, startTick, capabilities, voltas) {
        capabilities.voltasFound = true;
        var endings = readVoltaEndings(element);
        if (endings === null) {
            capabilities.unreadableVolta = true;
            return;
        }
        capabilities.voltaEndings = true;

        var length = finiteNumber(readProperty(readProperty(element, "spannerTicks"), "ticks"));
        var from = finiteNumber(startTick);
        if (from === null) {
            return;
        }
        voltas.push({
            startTick: from,
            endTick: (length !== null && length > 0) ? from + length : null,
            endings: endings
        });
    }

    /**
     * Some builds expose spanners on the score rather than on the measure.
     * Worth a look, because voltas are the one repeat feature that is easy to
     * miss and expensive to get wrong.
     */
    function collectScoreVoltas(score, capabilities, voltas) {
        var spanners = readProperty(score, "spanners");
        var count = finiteNumber(readProperty(spanners, "length"));
        if (count === null) {
            return;
        }
        capabilities.scoreSpanners = true;

        for (var i = 0; i < count; i++) {
            var spanner = spanners[i];
            if (String(readProperty(spanner, "name")) !== "Volta") {
                continue;
            }
            var startTick = finiteNumber(readProperty(readProperty(spanner, "spannerTick"), "ticks"));
            if (startTick === null) {
                continue;
            }
            collectVolta(spanner, startTick, capabilities, voltas);
        }
    }

    /** Marks every measure covered by a volta with that volta's ending numbers. */
    function applyVoltas(rows, voltas) {
        for (var v = 0; v < voltas.length; v++) {
            var volta = voltas[v];
            for (var i = 0; i < rows.length; i++) {
                var tick = rows[i].tick;
                if (tick === null || tick < volta.startTick) {
                    continue;
                }
                // A volta with an unreadable length covers its own measure only.
                var limit = volta.endTick !== null ? volta.endTick : volta.startTick + 1;
                if (tick < limit) {
                    rows[i].voltaEndings = volta.endings;
                }
            }
        }
    }

    /**
     * Walks the score once and records everything the export needs from the
     * written measures, plus which parts of the API answered.
     */
    function readMeasureTable(score) {
        var division = ticksPerQuarter();
        var cursor = score.newCursor();
        cursor.staffIdx = 0;
        cursor.voice = 0;
        cursor.rewind(rewindToScoreStart);
        if (!cursor.segment) {
            return null;
        }

        var capabilities = {
            cursorTime: false,
            repeatFlags: false,
            repeatBarlines: false,
            measureElements: false,
            scoreSpanners: false,
            voltasFound: false,
            voltaEndings: false,
            jumps: false,
            unreadableVolta: false,
            unreadableJump: false,
            unreadableMarker: false
        };

        var rows = [];
        var voltas = [];

        while (rows.length < maxMeasures) {
            var measure = cursor.measure;
            var rawTime = finiteNumber(cursor.time);
            if (rawTime !== null) {
                capabilities.cursorTime = true;
            }

            var row = {
                tick: finiteNumber(cursor.tick),
                rawTime: rawTime,
                rawTempo: finiteNumber(cursor.tempo),
                displayNumber: displayedMeasureNumber(measure, rows.length + 1),
                tickLength: measureTickLength(measure, division),
                repeatStart: false,
                repeatEnd: false,
                repeatCount: 2,
                voltaEndings: null,
                jump: null,
                markers: []
            };

            readRepeatFlags(measure, row, capabilities);
            readMeasureElements(measure, row, capabilities, voltas);
            rows.push(row);

            if (!cursor.nextMeasure()) {
                break;
            }
        }

        // Voltas only mean anything inside a repeat, so scores without one
        // never touch the spanner API at all — it is the least-used corner of
        // the plugin API and therefore the least trustworthy.
        if (containsRepeatStructure(rows)) {
            phase("scanning spanners for voltas");
            collectScoreVoltas(score, capabilities, voltas);
        }
        applyVoltas(rows, voltas);

        return { rows: rows, capabilities: capabilities };
    }

    // ==================================================================
    // Unit calibration
    //
    // Cursor.time is documented as milliseconds and Cursor.tempo as quarter
    // notes per second, but both have been reported differently across plugin
    // API versions — and getting either wrong silently produces a map that is
    // off by a factor of 60 or 1000. So instead of trusting the documentation,
    // both units are derived from the score itself: the tick distance between
    // two measures and the tempo give an expected duration, and the ratio to
    // the observed cursor time identifies the unit pair in use.
    //
    // When Cursor.time is unavailable (MuseScore Studio 4) there is nothing to
    // calibrate against, so the tempo unit is inferred from its magnitude
    // instead: quarter notes per second sit around 0.5–8, BPM around 30–500.
    // ==================================================================

    function timeUnitCandidates() {
        return [
            { ratio: 1,     timeDivisor: 1,    tempoIsQuarterPerSecond: true,  label: "seconds + quarter notes/second" },
            { ratio: 60,    timeDivisor: 1,    tempoIsQuarterPerSecond: false, label: "seconds + BPM" },
            { ratio: 1000,  timeDivisor: 1000, tempoIsQuarterPerSecond: true,  label: "milliseconds + quarter notes/second" },
            { ratio: 60000, timeDivisor: 1000, tempoIsQuarterPerSecond: false, label: "milliseconds + BPM" }
        ];
    }

    /** Median tempo reading, used to tell quarter notes per second from BPM. */
    function medianTempo(rows) {
        var values = [];
        for (var i = 0; i < rows.length; i++) {
            if (rows[i].rawTempo !== null && rows[i].rawTempo > 0) {
                values.push(rows[i].rawTempo);
            }
        }
        if (values.length === 0) {
            return null;
        }
        values.sort(function (a, b) { return a - b; });
        return values[Math.floor(values.length / 2)];
    }

    function calibrateUnits(rows) {
        var division = ticksPerQuarter();
        var ratios = [];

        for (var i = 0; i + 1 < rows.length; i++) {
            var current = rows[i];
            var next = rows[i + 1];
            if (current.rawTime === null || next.rawTime === null) continue;
            if (current.tick === null || next.tick === null) continue;
            if (current.rawTempo === null || current.rawTempo <= 0) continue;

            var quarters = (next.tick - current.tick) / division;
            var observed = next.rawTime - current.rawTime;
            if (quarters <= 0 || observed <= 0) continue;

            // Expected duration if tempo were quarter notes per second and
            // time were seconds; every other unit pair shows up as a constant
            // factor on top of that.
            ratios.push(observed / (quarters / current.rawTempo));
        }

        var candidates = timeUnitCandidates();

        if (ratios.length > 0) {
            ratios.sort(function (a, b) { return a - b; });
            var median = ratios[Math.floor(ratios.length / 2)];
            if (median > 0) {
                var best = null;
                var bestDistance = 0;
                for (var c = 0; c < candidates.length; c++) {
                    var distance = Math.abs(Math.log(median) - Math.log(candidates[c].ratio));
                    if (best === null || distance < bestDistance) {
                        best = candidates[c];
                        bestDistance = distance;
                    }
                }
                // Within a factor of ~1.6 of a known unit pair we trust the
                // match; anything else means the score fought the heuristic.
                if (bestDistance <= 0.5) {
                    return {
                        timeDivisor: best.timeDivisor,
                        tempoIsQuarterPerSecond: best.tempoIsQuarterPerSecond,
                        label: best.label,
                        confident: true
                    };
                }
            }
        }

        // No usable Cursor.time: decide the tempo unit on magnitude alone.
        // Real music sits far from the 8-30 gap between the two scales.
        var tempo = medianTempo(rows);
        if (tempo !== null && tempo >= 20) {
            return {
                timeDivisor: 1000,
                tempoIsQuarterPerSecond: false,
                label: "Cursor.tempo in BPM (Cursor.time unusable)",
                confident: true
            };
        }
        if (tempo !== null && tempo > 0) {
            return {
                timeDivisor: 1000,
                tempoIsQuarterPerSecond: true,
                label: "Cursor.tempo in quarter notes/second (Cursor.time unusable)",
                confident: true
            };
        }

        return {
            timeDivisor: 1000,
            tempoIsQuarterPerSecond: true,
            label: "milliseconds + quarter notes/second (assumed)",
            confident: false
        };
    }

    function tempoToBpm(rawTempo, units) {
        if (rawTempo === null || rawTempo <= 0) {
            return null;
        }
        return units.tempoIsQuarterPerSecond ? rawTempo * 60 : rawTempo;
    }

    function quarterNotesPerSecond(rawTempo, units) {
        if (rawTempo === null || rawTempo <= 0) {
            return null;
        }
        return units.tempoIsQuarterPerSecond ? rawTempo : rawTempo / 60;
    }

    // ==================================================================
    // The timeline
    //
    // Written-measure durations, which the playback order is then laid out
    // against. MuseScore's tempo map is keyed by written position, so a
    // measure played twice lasts the same both times and the durations can
    // simply be accumulated along the playback order.
    // ==================================================================

    /**
     * Samples Cursor.tempo at every chord/rest position to build a
     * piecewise-constant tempo curve. Those are exactly the positions
     * MuseScore attaches tempo changes to, so nothing is lost by only looking
     * there.
     *
     * This deliberately does NOT use rewindToTick() to sample on a fixed grid.
     * A bar of whole rests has a segment only at its start, so most grid ticks
     * have no segment at all; rewindToTick() then parks the cursor on nothing
     * and reading tick/tempo off it takes MuseScore Studio 4 down with a hard
     * crash that no try/catch can intercept. next() can only ever stop on a
     * real position.
     */
    function sampleTempoCurve(score, rows, units) {
        var cursor = score.newCursor();
        cursor.staffIdx = 0;
        cursor.voice = 0;
        cursor.rewind(rewindToScoreStart);
        if (!cursor.segment) {
            return null;
        }

        // Seed with the measure starts, which are known good readings.
        var samples = [];
        for (var i = 0; i < rows.length; i++) {
            var seedQps = quarterNotesPerSecond(rows[i].rawTempo, units);
            if (rows[i].tick !== null && seedQps !== null) {
                samples.push({ tick: rows[i].tick, qps: seedQps });
            }
        }

        var guard = 0;
        while (guard < maxTempoSamples) {
            guard++;
            var tick = finiteNumber(cursor.tick);
            var qps = quarterNotesPerSecond(finiteNumber(cursor.tempo), units);
            if (tick !== null && qps !== null) {
                samples.push({ tick: tick, qps: qps });
            }
            if (!cursor.next()) {
                break;
            }
        }

        if (samples.length === 0) {
            return null;
        }

        samples.sort(function (a, b) { return a.tick - b.tick; });

        // Collapse duplicate ticks; a snapping cursor produces plenty.
        var curve = [];
        for (var s = 0; s < samples.length; s++) {
            if (curve.length > 0 && curve[curve.length - 1].tick === samples[s].tick) {
                continue;
            }
            curve.push(samples[s]);
        }
        return curve;
    }

    /** Integrates the tempo curve over a tick range, in seconds. */
    function integrateSeconds(curve, fromTick, toTick) {
        if (curve === null || toTick <= fromTick) {
            return null;
        }
        var division = ticksPerQuarter();
        var seconds = 0;

        for (var i = 0; i < curve.length; i++) {
            var segmentStart = curve[i].tick;
            var segmentEnd = (i + 1 < curve.length) ? curve[i + 1].tick : toTick;

            var from = Math.max(segmentStart, fromTick);
            var to = Math.min(segmentEnd, toTick);
            if (to <= from) {
                continue;
            }
            seconds += ((to - from) / division) / curve[i].qps;
        }

        return seconds > 0 ? seconds : null;
    }

    /**
     * Duration of every written measure. Cursor.time deltas win where they
     * exist; otherwise the tempo curve is integrated; the last measure always
     * comes from the tempo curve, since it has no successor to measure against.
     */
    function measureDurations(score, rows, units) {
        var division = ticksPerQuarter();
        var curve = sampleTempoCurve(score, rows, units);
        var durations = [];
        var source = "tempo map (integrated)";

        if (!units.confident) {
            source = "tempo map (assumed units)";
        }
        if (rows[0].rawTime !== null && units.confident) {
            source = "Cursor.time";
        }

        for (var i = 0; i < rows.length; i++) {
            var row = rows[i];
            var duration = null;

            if (source === "Cursor.time" && i + 1 < rows.length
                    && row.rawTime !== null && rows[i + 1].rawTime !== null) {
                duration = (rows[i + 1].rawTime - row.rawTime) / units.timeDivisor;
            }

            if (duration === null && row.tick !== null) {
                var endTick = (i + 1 < rows.length && rows[i + 1].tick !== null)
                        ? rows[i + 1].tick
                        : (row.tickLength !== null ? row.tick + row.tickLength : null);
                if (endTick !== null) {
                    duration = integrateSeconds(curve, row.tick, endTick);
                    if (duration === null) {
                        // No tempo curve: fall back to a constant tempo measure.
                        var qps = quarterNotesPerSecond(row.rawTempo, units);
                        if (qps !== null) {
                            duration = ((endTick - row.tick) / division) / qps;
                        }
                    }
                }
            }

            if (duration !== null && !(duration > 0)) {
                duration = null;
            }
            durations.push(duration);
        }

        // How densely the tempo could be sampled decides whether a gradual
        // rit./accel. inside a bar is resolved or flattened to its starting
        // tempo, so both facts are reported rather than left invisible.
        var samplePoints = (curve === null) ? 0 : curve.length;
        var tempoVaries = false;
        if (curve !== null) {
            for (var c = 1; c < curve.length; c++) {
                if (curve[c].qps !== curve[0].qps) {
                    tempoVaries = true;
                    break;
                }
            }
        }

        return {
            durations: durations,
            samplePoints: samplePoints,
            tempoVaries: tempoVaries,
            source: curve === null && source !== "Cursor.time"
                    ? "tempo at measure starts (segment walk unavailable)"
                    : (source === "Cursor.time"
                        ? source
                        : source + ", " + samplePoints + " sample points"),
            origin: (source === "Cursor.time" && rows[0].rawTime !== null)
                    ? rows[0].rawTime / units.timeDivisor
                    : 0
        };
    }

    // ==================================================================
    // Playback order
    // ==================================================================

    function hasMarker(row, label) {
        for (var i = 0; i < row.markers.length; i++) {
            if (row.markers[i] === label) {
                return true;
            }
        }
        return false;
    }

    function findMarker(rows, label) {
        if (label === "start") {
            return 0;
        }
        for (var i = 0; i < rows.length; i++) {
            if (hasMarker(rows[i], label)) {
                return i;
            }
        }
        return -1;
    }

    /** Highest volta ending number anywhere in the score. */
    function highestEnding(rows) {
        var highest = 1;
        for (var i = 0; i < rows.length; i++) {
            var endings = rows[i].voltaEndings;
            if (endings === null) continue;
            for (var e = 0; e < endings.length; e++) {
                if (endings[e] > highest) {
                    highest = endings[e];
                }
            }
        }
        return highest;
    }

    function containsRepeatStructure(rows) {
        for (var i = 0; i < rows.length; i++) {
            if (rows[i].repeatStart || rows[i].repeatEnd || rows[i].jump !== null
                    || rows[i].voltaEndings !== null) {
                return true;
            }
        }
        return false;
    }

    /**
     * Unrolls the written score into playback order: repeat barlines with
     * their repeat counts, voltas, and D.C./D.S. jumps with their Fine and
     * Coda targets. This is the same shape of algorithm MuseScore uses to
     * build its own repeat list.
     *
     * After a jump, repeats are not taken again and only the last volta ending
     * is played — the usual convention for D.C./D.S. without "con repetizione".
     */
    function unrollPlaybackOrder(rows) {
        var order = [];
        var playCounts = {};
        var jumpsTaken = {};
        var lastEnding = highestEnding(rows);

        var index = 0;
        var sectionStart = 0;
        var sectionPass = 1;
        var repeatsActive = true;
        var playUntil = "";
        var continueAt = "";
        var tookJump = false;
        var firstJumpAt = -1;
        var returning = false;
        var guard = 0;

        while (index < rows.length && guard < maxPlaybackEvents) {
            guard++;
            var row = rows[index];

            // Entering a repeat section from the front starts a new count;
            // arriving back here from its end barline must not, or the pass
            // counter would reset and the volta filter would never advance.
            if (row.repeatStart && repeatsActive && !returning) {
                sectionStart = index;
                sectionPass = 1;
            }
            returning = false;

            // Volta filter: skip endings that do not belong to this pass.
            if (row.voltaEndings !== null) {
                var wanted = repeatsActive ? sectionPass : lastEnding;
                var playsHere = false;
                for (var e = 0; e < row.voltaEndings.length; e++) {
                    if (row.voltaEndings[e] === wanted) {
                        playsHere = true;
                    }
                }
                if (!playsHere) {
                    index++;
                    continue;
                }
            }

            order.push(index);

            // Fine ends the piece once a D.C./D.S. al Fine has been taken.
            if (playUntil === "fine" && hasMarker(row, "fine")) {
                break;
            }

            // "To Coda" hands over to the coda section.
            if (playUntil === "coda" && hasMarker(row, "coda")) {
                var codaIndex = findMarker(rows, continueAt === "" ? "codab" : continueAt);
                if (codaIndex >= 0) {
                    playUntil = "";
                    continueAt = "";
                    index = codaIndex;
                    continue;
                }
            }

            if (repeatsActive && row.repeatEnd) {
                var key = String(index);
                var played = (playCounts[key] === undefined ? 0 : playCounts[key]) + 1;
                playCounts[key] = played;
                if (played < row.repeatCount) {
                    sectionPass++;
                    index = sectionStart;
                    returning = true;
                    continue;
                }
            }

            if (row.jump !== null && jumpsTaken[String(index)] === undefined) {
                jumpsTaken[String(index)] = true;
                var target = findMarker(rows, row.jump.jumpTo);
                if (target >= 0) {
                    if (!tookJump) {
                        // Everything already emitted is plain sequential
                        // playback; only what follows depends on how the jump
                        // was read.
                        firstJumpAt = order.length;
                    }
                    tookJump = true;
                    repeatsActive = false;
                    playUntil = row.jump.playUntil;
                    continueAt = row.jump.continueAt;
                    index = target;
                    continue;
                }
            }

            index++;
        }

        return {
            order: order,
            tookJump: tookJump,
            firstJumpAt: firstJumpAt,
            hitGuard: guard >= maxPlaybackEvents
        };
    }

    /** True when a cursor walk really followed playback order. */
    function looksExpanded(expandedRows, notatedRows) {
        if (expandedRows === null || expandedRows.length === 0) {
            return false;
        }
        if (expandedRows.length !== notatedRows.length) {
            return true;
        }
        for (var i = 1; i < expandedRows.length; i++) {
            var previous = expandedRows[i - 1].tick;
            var current = expandedRows[i].tick;
            if (previous !== null && current !== null && current <= previous) {
                return true;
            }
        }
        return false;
    }

    /** Walks the score with Cursor.expandRepeat set, where the build has it. */
    function walkExpandedCursor(score) {
        var cursor = score.newCursor();
        try {
            cursor.expandRepeat = true;
            if (readProperty(cursor, "expandRepeat") !== true) {
                return null;
            }
        } catch (err) {
            return null;
        }

        cursor.staffIdx = 0;
        cursor.voice = 0;
        cursor.rewind(rewindToScoreStart);
        if (!cursor.segment) {
            return null;
        }

        var rows = [];
        while (rows.length < maxPlaybackEvents) {
            rows.push({ tick: finiteNumber(cursor.tick) });
            if (!cursor.nextMeasure()) {
                break;
            }
        }
        return rows;
    }

    /** Maps measure start ticks back to written measure indices. */
    function tickIndexMap(rows) {
        var map = {};
        for (var i = 0; i < rows.length; i++) {
            if (rows[i].tick !== null) {
                map[String(rows[i].tick)] = i;
            }
        }
        return map;
    }

    // ==================================================================
    // Building the exported rows
    // ==================================================================

    /**
     * Lays the written measure durations out along the playback order and
     * counts repeat occurrences.
     */
    function buildEvents(rows, order, timeline, units, forceReview, reviewFrom) {
        var events = [];
        var occurrences = {};
        var elapsed = timeline.origin;
        var elapsedValid = true;

        for (var i = 0; i < order.length; i++) {
            var index = order[i];
            var row = rows[index];
            var duration = timeline.durations[index];

            var key = String(index);
            var occurrence = (occurrences[key] === undefined ? 0 : occurrences[key]) + 1;
            occurrences[key] = occurrence;

            var start = elapsedValid ? elapsed : null;
            var end = (start === null || duration === null) ? null : start + duration;

            if (duration === null) {
                elapsedValid = false;
            } else if (elapsedValid) {
                elapsed = elapsed + duration;
            }

            events.push({
                playIndex: i + 1,
                internalMeasure: index + 1,
                externalMeasure: row.displayNumber,
                occurrence: occurrence,
                startSeconds: start,
                endSeconds: end,
                durationSeconds: duration,
                tempoBpm: tempoToBpm(row.rawTempo, units),
                needsReview: forceReview
                        || (reviewFrom !== undefined && reviewFrom >= 0 && i >= reviewFrom)
                        || start === null || end === null || duration === null
            });
        }
        return events;
    }

    function eventsToCsv(events) {
        var lines = [csvHeader];
        for (var i = 0; i < events.length; i++) {
            var event = events[i];
            lines.push([
                csvCell(event.playIndex),
                csvCell(event.internalMeasure),
                csvCell(event.externalMeasure),
                csvCell(event.occurrence),
                csvCell(formatSeconds(event.startSeconds)),
                csvCell(formatSeconds(event.endSeconds)),
                csvCell(formatSeconds(event.durationSeconds)),
                csvCell(formatTempo(event.tempoBpm)),
                csvCell(event.needsReview ? "true" : "false")
            ].join(","));
        }
        return lines.join("\r\n");
    }

    // ==================================================================
    // File output
    // ==================================================================

    function scoreFileLabel(score) {
        var raw = readProperty(score, "scoreName");
        if (raw === undefined || raw === null || String(raw) === "") {
            raw = readProperty(score, "title");
        }
        var label = (raw === undefined || raw === null) ? "" : String(raw);
        label = label.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
        return label === "" ? "score" : label;
    }

    /** The folder the score itself lives in, when it has been saved. */
    function scoreDirectory(score) {
        var path = readProperty(score, "path");
        if (path === undefined || path === null) {
            return "";
        }
        var text = String(path).replace(/\\/g, "/");
        var cut = text.lastIndexOf("/");
        return cut > 0 ? text.substring(0, cut) : "";
    }

    /**
     * Writes the CSV next to the score, then to the home folder, then to the
     * temp folder. FileIO is not available on every MuseScore build, so every
     * step is guarded and a failure only costs the file — the CSV is still in
     * the console and in the plugin window.
     */
    function writeCsvFile(score, csv, label) {
        var fileName = "choirspace-measure-playback-map-" + label + ".csv";
        var directories = [];

        var beside = scoreDirectory(score);
        if (beside !== "") {
            directories.push(beside);
        }
        try {
            var home = outputFile.homePath();
            if (home) directories.push(String(home));
        } catch (err) {
            // FileIO.homePath() unavailable on this build.
        }
        try {
            var temp = outputFile.tempPath();
            if (temp) directories.push(String(temp));
        } catch (err2) {
            // FileIO.tempPath() unavailable on this build.
        }

        for (var i = 0; i < directories.length; i++) {
            var path = directories[i].replace(/[\/\\]+$/, "") + "/" + fileName;
            try {
                outputFile.source = path;
                if (outputFile.write(csv)) {
                    return { written: true, path: path };
                }
            } catch (err3) {
                // Try the next candidate directory.
            }
        }

        return { written: false, path: "" };
    }

    // ==================================================================
    // Entry point
    // ==================================================================

    function fail(message) {
        plugin.failed = true;
        plugin.statusText = message;
        plugin.detailText = "";
        plugin.csvText = "";
        plugin.outputPathText = "";
        plugin.warningList = [];
        console.log("[Choirspace] Export Measure Playback Map failed: " + message);
    }

    /** One-line summary of what this MuseScore build let the plugin read. */
    function capabilityReport(capabilities, timeline) {
        var parts = [];
        parts.push("timing: " + timeline.source);
        parts.push("repeat flags: " + (capabilities.repeatFlags ? "yes"
                : (capabilities.repeatBarlines ? "via barlines" : "no")));
        parts.push("voltas: " + (capabilities.voltaEndings ? "yes"
                : (capabilities.voltasFound ? "found but unreadable"
                : (capabilities.measureElements || capabilities.scoreSpanners ? "none found" : "not inspectable"))));
        parts.push("jumps: " + (capabilities.jumps ? "yes"
                : (capabilities.measureElements ? "none found" : "not inspectable")));
        return parts.join(" · ");
    }

    /**
     * Progress marker. Each phase is logged before it starts, so that if a
     * MuseScore build dies inside one of the plugin API calls the log still
     * says which one — a native crash takes the whole application with it and
     * cannot be caught in JavaScript.
     */
    function phase(name) {
        console.log("[Choirspace] step: " + name);
    }

    onRun: {
        try {
            runExport();
        } catch (err) {
            fail("The export stopped with an internal error: " + err
                    + " — please report this together with your MuseScore version.");
        }
    }

    function runExport() {
        var score = curScore;

        if (!score) {
            fail("No score is open. Open a score in MuseScore and run the plugin again.");
            return;
        }

        phase("reading measures");
        var table = readMeasureTable(score);
        if (table === null || table.rows.length === 0) {
            fail("Could not read any measures from this score. The score appears to be empty.");
            return;
        }

        var rows = table.rows;
        var capabilities = table.capabilities;
        var units = calibrateUnits(rows);

        phase("building the timeline");
        var timeline = measureDurations(score, rows, units);
        var hasRepeats = containsRepeatStructure(rows);

        var warnings = [];
        var order = null;
        var mode = "written";
        var forceReview = false;
        var reviewFrom = -1;

        // 1. Let MuseScore expand the repeats if this build can.
        phase("checking Cursor.expandRepeat");
        var expandedRows = walkExpandedCursor(score);
        if (looksExpanded(expandedRows, rows)) {
            var indexByTick = tickIndexMap(rows);
            order = [];
            for (var e = 0; e < expandedRows.length; e++) {
                var key = String(expandedRows[e].tick);
                if (indexByTick.hasOwnProperty(key)) {
                    order.push(indexByTick[key]);
                } else {
                    forceReview = true;
                }
            }
            mode = "MuseScore's own expanded playback order";
        }

        // 2. Otherwise unroll the repeat structure ourselves.
        if (order === null && hasRepeats
                && (capabilities.repeatFlags || capabilities.repeatBarlines)) {
            phase("unrolling repeats");
            var unrolled = unrollPlaybackOrder(rows);
            order = unrolled.order;
            mode = "repeats unrolled by the plugin";

            if (unrolled.hitGuard) {
                warnings.push("The repeat structure did not terminate within " + maxPlaybackEvents
                        + " measures, so the export was cut short. Please check the score for a repeat or jump that cannot resolve.");
                forceReview = true;
            }
            if (unrolled.tookJump) {
                warnings.push("A D.C./D.S. jump was resolved. Rows from the jump onwards depend on how the plugin read it and are flagged needs_review — check those against MuseScore's own playback the first time you export this piece. Everything before the jump is plain sequential playback and is not flagged.");
                reviewFrom = unrolled.firstJumpAt;
            }
            if (capabilities.voltasFound && !capabilities.voltaEndings) {
                warnings.push("Voltas were found but their ending numbers could not be read, so first/second endings were played in written order.");
                forceReview = true;
            }
            if (!capabilities.measureElements && !capabilities.scoreSpanners) {
                warnings.push("This build does not expose measure elements or spanners, so voltas and D.C./D.S. jumps could not be inspected at all. Simple repeats were unrolled; if this score has first/second endings or a jump, the order is wrong.");
                forceReview = true;
            }
        }

        // 3. Nothing to unroll, or no way to read the structure.
        if (order === null) {
            order = [];
            for (var i = 0; i < rows.length; i++) {
                order.push(i);
            }
            if (hasRepeats) {
                warnings.push("Repeat structure was found but could not be read on this MuseScore build, so the export is in written order and every row is flagged needs_review=true.");
                forceReview = true;
            }
        }

        if (!units.confident) {
            warnings.push("Could not confirm the units of Cursor.time / Cursor.tempo from this score; assuming " + units.label + ". Spot-check the first measures against MuseScore's playback.");
        }

        // One sample per measure means the bars hold nothing the cursor can
        // stop on between their starts — typical of a whole-rest test score,
        // not of real music.
        if (timeline.tempoVaries && timeline.samplePoints > 0
                && timeline.samplePoints <= rows.length + 1) {
            warnings.push("This score has nothing inside its bars for the cursor to stop on, so the tempo could only be sampled once per measure. A gradual rit./accel. that changes within a bar is flattened to the tempo at that bar's start, and every later time shifts by the difference. Scores with actual notes are sampled at every note position and are not affected.");
        }

        var events = buildEvents(rows, order, timeline, units, forceReview, reviewFrom);
        var reviewCount = 0;
        for (var r = 0; r < events.length; r++) {
            if (events[r].needsReview) reviewCount++;
        }

        phase("writing the CSV");
        var csv = eventsToCsv(events);
        var output = writeCsvFile(score, csv, scoreFileLabel(score));

        plugin.failed = false;
        plugin.csvText = csv;
        plugin.warningList = warnings;
        plugin.statusText = events.length + " playback measure event"
                + (events.length === 1 ? "" : "s") + " from " + rows.length + " written measure"
                + (rows.length === 1 ? "" : "s") + ", " + reviewCount + " flagged needs_review.";
        plugin.detailText = "Order: " + mode + " · " + capabilityReport(capabilities, timeline);
        plugin.outputPathText = output.written
                ? output.path
                : "Not written to disk (FileIO unavailable or not writable) — copy the CSV below instead.";

        console.log("");
        console.log("[Choirspace] Export Measure Playback Map");
        console.log("[Choirspace] " + plugin.statusText);
        console.log("[Choirspace] " + plugin.detailText);
        console.log("[Choirspace] Units: " + units.label
                + (units.confident ? " (confirmed)" : " (assumed)"));
        console.log("[Choirspace] D.S./D.C./Coda handling must be tested separately against MuseScore's playback.");
        for (var w = 0; w < warnings.length; w++) {
            console.log("[Choirspace] WARNING: " + warnings[w]);
        }
        console.log("[Choirspace] Output file: " + plugin.outputPathText);
        console.log("===== CHOIRSPACE MEASURE PLAYBACK MAP CSV START =====");
        console.log(csv);
        console.log("===== CHOIRSPACE MEASURE PLAYBACK MAP CSV END =====");
        console.log("");
    }

    /** MuseScore 4 exposes quit(); MuseScore 3 dialogs close via Qt.quit(). */
    function closePlugin() {
        try {
            quit();
        } catch (err) {
            Qt.quit();
        }
    }

    // ==================================================================
    // Dialog
    //
    // Built from plain QtQuick items only. QtQuick.Controls and
    // QtQuick.Dialogs have incompatible import versions between MuseScore 3
    // (Qt 5) and MuseScore Studio 4 (Qt 6), and an import that cannot be
    // resolved stops the whole plugin from loading.
    // ==================================================================

    Rectangle {
        anchors.fill: parent
        color: "#fbfaf7"

        // Header and buttons are anchored to the top and bottom edges so the
        // CSV box simply fills whatever is left — no height arithmetic that
        // would need updating when a warning line appears.
        Column {
            id: headerBlock
            anchors.left: parent.left
            anchors.right: parent.right
            anchors.top: parent.top
            anchors.margins: 18
            spacing: 8

            Text {
                text: "Choirspace — Measure Playback Map"
                font.pixelSize: 18
                font.bold: true
                color: "#1f2420"
            }

            Text {
                width: headerBlock.width
                text: plugin.statusText
                wrapMode: Text.WordWrap
                font.pixelSize: 13
                color: plugin.failed ? "#8c2f1f" : "#3d4a41"
            }

            Text {
                width: headerBlock.width
                visible: !plugin.failed
                text: plugin.detailText
                wrapMode: Text.WordWrap
                font.pixelSize: 12
                color: "#6b7269"
            }

            Text {
                width: headerBlock.width
                visible: !plugin.failed
                text: "File: " + plugin.outputPathText
                wrapMode: Text.WrapAnywhere
                font.pixelSize: 12
                color: "#6b7269"
            }

            Repeater {
                model: plugin.warningList
                delegate: Text {
                    width: headerBlock.width
                    text: "⚠ " + modelData
                    wrapMode: Text.WordWrap
                    font.pixelSize: 12
                    color: "#8a6a1f"
                }
            }
        }

        Row {
            id: buttonRow
            anchors.left: parent.left
            anchors.bottom: parent.bottom
            anchors.margins: 18
            spacing: 10

            Rectangle {
                width: 130
                height: 34
                visible: !plugin.failed
                radius: 4
                color: copyArea.pressed ? "#3f5a48" : "#4a6b55"

                Text {
                    anchors.centerIn: parent
                    text: "Copy CSV"
                    color: "#ffffff"
                    font.pixelSize: 13
                    font.bold: true
                }

                MouseArea {
                    id: copyArea
                    anchors.fill: parent
                    onClicked: {
                        csvView.selectAll();
                        csvView.copy();
                        csvView.deselect();
                    }
                }
            }

            Rectangle {
                width: 100
                height: 34
                radius: 4
                color: closeArea.pressed ? "#ddd9d1" : "#eceae4"
                border.color: "#d8d5cd"
                border.width: 1

                Text {
                    anchors.centerIn: parent
                    text: "Close"
                    color: "#1f2420"
                    font.pixelSize: 13
                }

                MouseArea {
                    id: closeArea
                    anchors.fill: parent
                    onClicked: plugin.closePlugin()
                }
            }
        }

        Rectangle {
            anchors.left: parent.left
            anchors.right: parent.right
            anchors.top: headerBlock.bottom
            anchors.bottom: buttonRow.top
            anchors.leftMargin: 18
            anchors.rightMargin: 18
            anchors.topMargin: 12
            anchors.bottomMargin: 12
            visible: !plugin.failed
            color: "#ffffff"
            border.color: "#d8d5cd"
            border.width: 1

            Flickable {
                anchors.fill: parent
                anchors.margins: 8
                clip: true
                contentWidth: csvView.paintedWidth
                contentHeight: csvView.paintedHeight

                TextEdit {
                    id: csvView
                    text: plugin.csvText
                    readOnly: true
                    selectByMouse: true
                    wrapMode: TextEdit.NoWrap
                    font.family: "Courier New"
                    font.pixelSize: 12
                    color: "#1f2420"
                }
            }
        }
    }
}

// COPYING
//                    GNU GENERAL PUBLIC LICENSE
//                       Version 3, 29 June 2007
//
// Copyright (C) 2007 Free Software Foundation, Inc. <http://fsf.org/>
// Everyone is permitted to copy and distribute verbatim copies
// of this license document, but changing it is not allowed.
//
//                            Preamble
//
//  The GNU General Public License is a free, copyleft license for
//software and other kinds of works.
//
//  The licenses for most software and other practical works are designed
//to take away your freedom to share and change the works.  By contrast,
//the GNU General Public License is intended to guarantee your freedom to
//share and change all versions of a program--to make sure it remains free
//software for all its users.  We, the Free Software Foundation, use the
//GNU General Public License for most of our software; it applies also to
//any other work released this way by its authors.  You can apply it to
//your programs, too.
//
//  When we speak of free software, we are referring to freedom, not
//price.  Our General Public Licenses are designed to make sure that you
//have the freedom to distribute copies of free software (and charge for
//them if you wish), that you receive source code or can get it if you
//want it, that you can change the software or use pieces of it in new
//free programs, and that you know you can do these things.
//
//  To protect your rights, we need to prevent others from denying you
//these rights or asking you to surrender the rights.  Therefore, you have
//certain responsibilities if you distribute copies of the software, or if
//you modify it: responsibilities to respect the freedom of others.
//
//  For example, if you distribute copies of such a program, whether
//gratis or for a fee, you must pass on to the recipients the same
//freedoms that you received.  You must make sure that they, too, receive
//or can get the source code.  And you must show them these terms so they
//know their rights.
//
//  Developers that use the GNU GPL protect your rights with two steps:
//(1) assert copyright on the software, and (2) offer you this License
//giving you legal permission to copy, distribute and/or modify it.
//
//  For the developers' and authors' protection, the GPL clearly explains
//that there is no warranty for this free software.  For both users' and
//authors' sake, the GPL requires that modified versions be marked as
//changed, so that their problems will not be attributed erroneously to
//authors of previous versions.
//
//  Some devices are designed to deny users access to install or run
//modified versions of the software inside them, although the manufacturer
//can do so.  This is fundamentally incompatible with the aim of
//protecting users' freedom to change the software.  The systematic
//pattern of such abuse occurs in the area of products for individuals to
//use, which is precisely where it is most unacceptable.  Therefore, we
//have designed this version of the GPL to prohibit the practice for those
//products.  If such problems arise substantially in other domains, we
//stand ready to extend this provision to those domains in future versions
//of the GPL, as needed to protect the freedom of users.
//
//  Finally, every program is threatened constantly by software patents.
//States should not allow patents to restrict development and use of
//software on general-purpose computers, but in those that do, we wish to
//avoid the special danger that patents applied to a free program could
//make it effectively proprietary.  To prevent this, the GPL assures that
//patents cannot be used to render the program non-free.
//
//  The precise terms and conditions for copying, distribution and
//modification follow.
//
//                       TERMS AND CONDITIONS
//
//  0. Definitions.
//
//  "This License" refers to version 3 of the GNU General Public License.
//
//  "Copyright" also means copyright-like laws that apply to other kinds of
//works, such as semiconductor masks.
//
//  "The Program" refers to any copyrightable work licensed under this
//License.  Each licensee is addressed as "you".  "Licensees" and
//"recipients" may be individuals or organizations.
//
//  To "modify" a work means to copy from or adapt all or part of the work
//in a fashion requiring copyright permission, other than the making of an
//exact copy.  The resulting work is called a "modified version" of the
//earlier work or a work "based on" the earlier work.
//
//  A "covered work" means either the unmodified Program or a work based
//on the Program.
//
//  To "propagate" a work means to do anything with it that, without
//permission, would make you directly or secondarily liable for
//infringement under applicable copyright law, except executing it on a
//computer or modifying a private copy.  Propagation includes copying,
//distribution (with or without modification), making available to the
//public, and in some countries other activities as well.
//
//  To "convey" a work means any kind of propagation that enables other
//parties to make or receive copies.  Mere interaction with a user through
//a computer network, with no transfer of a copy, is not conveying.
//
//  An interactive user interface displays "Appropriate Legal Notices"
//to the extent that it includes a convenient and prominently visible
//feature that (1) displays an appropriate copyright notice, and (2)
//tells the user that there is no warranty for the work (except to the
//extent that warranties are provided), that licensees may convey the
//work under this License, and how to view a copy of this License.  If
//the interface presents a list of user commands or options, such as a
//menu, a prominent item in the list meets this criterion.
//
//  1. Source Code.
//
//  The "source code" for a work means the preferred form of the work
//for making modifications to it.  "Object code" means any non-source
//form of a work.
//
//  A "Standard Interface" means an interface that either is an official
//standard defined by a recognized standards body, or, in the case of
//interfaces specified for a particular programming language, one that
//is widely used among developers working in that language.
//
//  The "System Libraries" of an executable work include anything, other
//than the work as a whole, that (a) is included in the normal form of
//packaging a Major Component, but which is not part of that Major
//Component, and (b) serves only to enable use of the work with that
//Major Component, or to implement a Standard Interface for which an
//implementation is available to the public in source code form.  A
//"Major Component", in this context, means a major essential component
//(kernel, window system, and so on) of the specific operating system
//(if any) on which the executable work runs, or a compiler used to
//produce the work, or an object code interpreter used to run it.
//
//  The "Corresponding Source" for a work in object code form means all
//the source code needed to generate, install, and (for an executable
//work) run the object code and to modify the work, including scripts to
//control those activities.  However, it does not include the work's
//System Libraries, or general-purpose tools or generally available free
//programs which are used unmodified in performing those activities but
//which are not part of the work.  For example, Corresponding Source
//includes interface definition files associated with source files for
//the work, and the source code for shared libraries and dynamically
//linked subprograms that the work is specifically designed to require,
//such as by intimate data communication or control flow between those
//subprograms and other parts of the work.
//
//  The Corresponding Source need not include anything that users
//can regenerate automatically from other parts of the Corresponding
//Source.
//
//  The Corresponding Source for a work in source code form is that
//same work.
//
//  2. Basic Permissions.
//
//  All rights granted under this License are granted for the term of
//copyright on the Program, and are irrevocable provided the stated
//conditions are met.  This License explicitly affirms your unlimited
//permission to run the unmodified Program.  The output from running a
//covered work is covered by this License only if the output, given its
//content, constitutes a covered work.  This License acknowledges your
//rights of fair use or other equivalent, as provided by copyright law.
//
//  You may make, run and propagate covered works that you do not
//convey, without conditions so long as your license otherwise remains
//in force.  You may convey covered works to others for the sole purpose
//of having them make modifications exclusively for you, or provide you
//with facilities for running those works, provided that you comply with
//the terms of this License in conveying all material for which you do
//not control copyright.  Those thus making or running the covered works
//for you must do so exclusively on your behalf, under your direction
//and control, on terms that prohibit them from making any copies of
//your copyrighted material outside their relationship with you.
//
//  Conveying under any other circumstances is permitted solely under
//the conditions stated below.  Sublicensing is not allowed; section 10
//makes it unnecessary.
//
//  3. Protecting Users' Legal Rights From Anti-Circumvention Law.
//
//  No covered work shall be deemed part of an effective technological
//measure under any applicable law fulfilling obligations under article
//11 of the WIPO copyright treaty adopted on 20 December 1996, or
//similar laws prohibiting or restricting circumvention of such
//measures.
//
//  When you convey a covered work, you waive any legal power to forbid
//circumvention of technological measures to the extent such circumvention
//is effected by exercising rights under this License with respect to
//the covered work, and you disclaim any intention to limit operation or
//modification of the work as a means of enforcing, against the work's
//users, your or third parties' legal rights to forbid circumvention of
//technological measures.
//
//  4. Conveying Verbatim Copies.
//
//  You may convey verbatim copies of the Program's source code as you
//receive it, in any medium, provided that you conspicuously and
//appropriately publish on each copy an appropriate copyright notice;
//keep intact all notices stating that this License and any
//non-permissive terms added in accord with section 7 apply to the code;
//keep intact all notices of the absence of any warranty; and give all
//recipients a copy of this License along with the Program.
//
//  You may charge any price or no price for each copy that you convey,
//and you may offer support or warranty protection for a fee.
//
//  5. Conveying Modified Source Versions.
//
//  You may convey a work based on the Program, or the modifications to
//produce it from the Program, in the form of source code under the
//terms of section 4, provided that you also meet all of these conditions:
//
//    a) The work must carry prominent notices stating that you modified
//    it, and giving a relevant date.
//
//    b) The work must carry prominent notices stating that it is
//    released under this License and any conditions added under section
//    7.  This requirement modifies the requirement in section 4 to
//    "keep intact all notices".
//
//    c) You must license the entire work, as a whole, under this
//    License to anyone who comes into possession of a copy.  This
//    License will therefore apply, along with any applicable section 7
//    additional terms, to the whole of the work, and all its parts,
//    regardless of how they are packaged.  This License gives no
//    permission to license the work in any other way, but it does not
//    invalidate such permission if you have separately received it.
//
//    d) If the work has interactive user interfaces, each must display
//    Appropriate Legal Notices; however, if the Program has interactive
//    interfaces that do not display Appropriate Legal Notices, your
//    work need not make them do so.
//
//  A compilation of a covered work with other separate and independent
//works, which are not by their nature extensions of the covered work,
//and which are not combined with it such as to form a larger program,
//in or on a volume of a storage or distribution medium, is called an
//"aggregate" if the compilation and its resulting copyright are not
//used to limit the access or legal rights of the compilation's users
//beyond what the individual works permit.  Inclusion of a covered work
//in an aggregate does not cause this License to apply to the other
//parts of the aggregate.
//
//  6. Conveying Non-Source Forms.
//
//  You may convey a covered work in object code form under the terms
//of sections 4 and 5, provided that you also convey the
//machine-readable Corresponding Source under the terms of this License,
//in one of these ways:
//
//    a) Convey the object code in, or embodied in, a physical product
//    (including a physical distribution medium), accompanied by the
//    Corresponding Source fixed on a durable physical medium
//    customarily used for software interchange.
//
//    b) Convey the object code in, or embodied in, a physical product
//    (including a physical distribution medium), accompanied by a
//    written offer, valid for at least three years and valid for as
//    long as you offer spare parts or customer support for that product
//    model, to give anyone who possesses the object code either (1) a
//    copy of the Corresponding Source for all the software in the
//    product that is covered by this License, on a durable physical
//    medium customarily used for software interchange, for a price no
//    more than your reasonable cost of physically performing this
//    conveying of source, or (2) access to copy the
//    Corresponding Source from a network server at no charge.
//
//    c) Convey individual copies of the object code with a copy of the
//    written offer to provide the Corresponding Source.  This
//    alternative is allowed only occasionally and noncommercially, and
//    only if you received the object code with such an offer, in accord
//    with subsection 6b.
//
//    d) Convey the object code by offering access from a designated
//    place (gratis or for a charge), and offer equivalent access to the
//    Corresponding Source in the same way through the same place at no
//    further charge.  You need not require recipients to copy the
//    Corresponding Source along with the object code.  If the place to
//    copy the object code is a network server, the Corresponding Source
//    may be on a different server (operated by you or a third party)
//    that supports equivalent copying facilities, provided you maintain
//    clear directions next to the object code saying where to find the
//    Corresponding Source.  Regardless of what server hosts the
//    Corresponding Source, you remain obligated to ensure that it is
//    available for as long as needed to satisfy these requirements.
//
//    e) Convey the object code using peer-to-peer transmission, provided
//    you inform other peers where the object code and Corresponding
//    Source of the work are being offered to the general public at no
//    charge under subsection 6d.
//
//  A separable portion of the object code, whose source code is excluded
//from the Corresponding Source as a System Library, need not be
//included in conveying the object code work.
//
//  A "User Product" is either (1) a "consumer product", which means any
//tangible personal property which is normally used for personal, family,
//or household purposes, or (2) anything designed or sold for incorporation
//into a dwelling.  In determining whether a product is a consumer product,
//doubtful cases shall be resolved in favor of coverage.  For a particular
//product received by a particular user, "normally used" refers to a
//typical or common use of that class of product, regardless of the status
//of the particular user or of the way in which the particular user
//actually uses, or expects or is expected to use, the product.  A product
//is a consumer product regardless of whether the product has substantial
//commercial, industrial or non-consumer uses, unless such uses represent
//the only significant mode of use of the product.
//
//  "Installation Information" for a User Product means any methods,
//procedures, authorization keys, or other information required to install
//and execute modified versions of a covered work in that User Product from
//a modified version of its Corresponding Source.  The information must
//suffice to ensure that the continued functioning of the modified object
//code is in no case prevented or interfered with solely because
//modification has been made.
//
//  If you convey an object code work under this section in, or with, or
//specifically for use in, a User Product, and the conveying occurs as
//part of a transaction in which the right of possession and use of the
//User Product is transferred to the recipient in perpetuity or for a
//fixed term (regardless of how the transaction is characterized), the
//Corresponding Source conveyed under this section must be accompanied
//by the Installation Information.  But this requirement does not apply
//if neither you nor any third party retains the ability to install
//modified object code on the User Product (for example, the work has
//been installed in ROM).
//
//  The requirement to provide Installation Information does not include a
//requirement to continue to provide support service, warranty, or updates
//for a work that has been modified or installed by the recipient, or for
//the User Product in which it has been modified or installed.  Access to a
//network may be denied when the modification itself materially and
//adversely affects the operation of the network or violates the rules and
//protocols for communication across the network.
//
//  Corresponding Source conveyed, and Installation Information provided,
//in accord with this section must be in a format that is publicly
//documented (and with an implementation available to the public in
//source code form), and must require no special password or key for
//unpacking, reading or copying.
//
//  7. Additional Terms.
//
//  "Additional permissions" are terms that supplement the terms of this
//License by making exceptions from one or more of its conditions.
//Additional permissions that are applicable to the entire Program shall
//be treated as though they were included in this License, to the extent
//that they are valid under applicable law.  If additional permissions
//apply only to part of the Program, that part may be used separately
//under those permissions, but the entire Program remains governed by
//this License without regard to the additional permissions.
//
//  When you convey a copy of a covered work, you may at your option
//remove any additional permissions from that copy, or from any part of
//it.  (Additional permissions may be written to require their own
//removal in certain cases when you modify the work.)  You may place
//additional permissions on material, added by you to a covered work,
//for which you have or can give appropriate copyright permission.
//
//  Notwithstanding any other provision of this License, for material you
//add to a covered work, you may (if authorized by the copyright holders of
//that material) supplement the terms of this License with terms:
//
//    a) Disclaiming warranty or limiting liability differently from the
//    terms of sections 15 and 16 of this License; or
//
//    b) Requiring preservation of specified reasonable legal notices or
//    author attributions in that material or in the Appropriate Legal
//    Notices displayed by works containing it; or
//
//    c) Prohibiting misrepresentation of the origin of that material, or
//    requiring that modified versions of such material be marked in
//    reasonable ways as different from the original version; or
//
//    d) Limiting the use for publicity purposes of names of licensors or
//    authors of the material; or
//
//    e) Declining to grant rights under trademark law for use of some
//    trade names, trademarks, or service marks; or
//
//    f) Requiring indemnification of licensors and authors of that
//    material by anyone who conveys the material (or modified versions of
//    it) with contractual assumptions of liability to the recipient, for
//    any liability that these contractual assumptions directly impose on
//    those licensors and authors.
//
//  All other non-permissive additional terms are considered "further
//restrictions" within the meaning of section 10.  If the Program as you
//received it, or any part of it, contains a notice stating that it is
//governed by this License along with a term that is a further
//restriction, you may remove that term.  If a license document contains
//a further restriction but permits relicensing or conveying under this
//License, you may add to a covered work material governed by the terms
//of that license document, provided that the further restriction does
//not survive such relicensing or conveying.
//
//  If you add terms to a covered work in accord with this section, you
//must place, in the relevant source files, a statement of the
//additional terms that apply to those files, or a notice indicating
//where to find the applicable terms.
//
//  Additional terms, permissive or non-permissive, may be stated in the
//form of a separately written license, or stated as exceptions;
//the above requirements apply either way.
//
//  8. Termination.
//
//  You may not propagate or modify a covered work except as expressly
//provided under this License.  Any attempt otherwise to propagate or
//modify it is void, and will automatically terminate your rights under
//this License (including any patent licenses granted under the third
//paragraph of section 11).
//
//  However, if you cease all violation of this License, then your
//license from a particular copyright holder is reinstated (a)
//provisionally, unless and until the copyright holder explicitly and
//finally terminates your license, and (b) permanently, if the copyright
//holder fails to notify you of the violation by some reasonable means
//prior to 60 days after the cessation.
//
//  Moreover, your license from a particular copyright holder is
//reinstated permanently if the copyright holder notifies you of the
//violation by some reasonable means, this is the first time you have
//received notice of violation of this License (for any work) from that
//copyright holder, and you cure the violation prior to 30 days after
//your receipt of the notice.
//
//  Termination of your rights under this section does not terminate the
//licenses of parties who have received copies or rights from you under
//this License.  If your rights have been terminated and not permanently
//reinstated, you do not qualify to receive new licenses for the same
//material under section 10.
//
//  9. Acceptance Not Required for Having Copies.
//
//  You are not required to accept this License in order to receive or
//run a copy of the Program.  Ancillary propagation of a covered work
//occurring solely as a consequence of using peer-to-peer transmission
//to receive a copy likewise does not require acceptance.  However,
//nothing other than this License grants you permission to propagate or
//modify any covered work.  These actions infringe copyright if you do
//not accept this License.  Therefore, by modifying or propagating a
//covered work, you indicate your acceptance of this License to do so.
//
//  10. Automatic Licensing of Downstream Recipients.
//
//  Each time you convey a covered work, the recipient automatically
//receives a license from the original licensors, to run, modify and
//propagate that work, subject to this License.  You are not responsible
//for enforcing compliance by third parties with this License.
//
//  An "entity transaction" is a transaction transferring control of an
//organization, or substantially all assets of one, or subdividing an
//organization, or merging organizations.  If propagation of a covered
//work results from an entity transaction, each party to that
//transaction who receives a copy of the work also receives whatever
//licenses to the work the party's predecessor in interest had or could
//give under the previous paragraph, plus a right to possession of the
//Corresponding Source of the work from the predecessor in interest, if
//the predecessor has it or can get it with reasonable efforts.
//
//  You may not impose any further restrictions on the exercise of the
//rights granted or affirmed under this License.  For example, you may
//not impose a license fee, royalty, or other charge for exercise of
//rights granted under this License, and you may not initiate litigation
//(including a cross-claim or counterclaim in a lawsuit) alleging that
//any patent claim is infringed by making, using, selling, offering for
//sale, or importing the Program or any portion of it.
//
//  11. Patents.
//
//  A "contributor" is a copyright holder who authorizes use under this
//License of the Program or a work on which the Program is based.  The
//work thus licensed is called the contributor's "contributor version".
//
//  A contributor's "essential patent claims" are all patent claims
//owned or controlled by the contributor, whether already acquired or
//hereafter acquired, that would be infringed by some manner, permitted
//by this License, of making, using, or selling its contributor version,
//but do not include claims that would be infringed only as a
//consequence of further modification of the contributor version.  For
//purposes of this definition, "control" includes the right to grant
//patent sublicenses in a manner consistent with the requirements of
//this License.
//
//  Each contributor grants you a non-exclusive, worldwide, royalty-free
//patent license under the contributor's essential patent claims, to
//make, use, sell, offer for sale, import and otherwise run, modify and
//propagate the contents of its contributor version.
//
//  In the following three paragraphs, a "patent license" is any express
//agreement or commitment, however denominated, not to enforce a patent
//(such as an express permission to practice a patent or covenant not to
//sue for patent infringement).  To "grant" such a patent license to a
//party means to make such an agreement or commitment not to enforce a
//patent against the party.
//
//  If you convey a covered work, knowingly relying on a patent license,
//and the Corresponding Source of the work is not available for anyone
//to copy, free of charge and under the terms of this License, through a
//publicly available network server or other readily accessible means,
//then you must either (1) cause the Corresponding Source to be so
//available, or (2) arrange to deprive yourself of the benefit of the
//patent license for this particular work, or (3) arrange, in a manner
//consistent with the requirements of this License, to extend the patent
//license to downstream recipients.  "Knowingly relying" means you have
//actual knowledge that, but for the patent license, your conveying the
//covered work in a country, or your recipient's use of the covered work
//in a country, would infringe one or more identifiable patents in that
//country that you have reason to believe are valid.
//
//  If, pursuant to or in connection with a single transaction or
//arrangement, you convey, or propagate by procuring conveyance of, a
//covered work, and grant a patent license to some of the parties
//receiving the covered work authorizing them to use, propagate, modify
//or convey a specific copy of the covered work, then the patent license
//you grant is automatically extended to all recipients of the covered
//work and works based on it.
//
//  A patent license is "discriminatory" if it does not include within
//the scope of its coverage, prohibits the exercise of, or is
//conditioned on the non-exercise of one or more of the rights that are
//specifically granted under this License.  You may not convey a covered
//work if you are a party to an arrangement with a third party that is
//in the business of distributing software, under which you make payment
//to the third party based on the extent of your activity of conveying
//the work, and under which the third party grants, to any of the
//parties who would receive the covered work from you, a discriminatory
//patent license (a) in connection with copies of the covered work
//conveyed by you (or copies made from those copies), or (b) primarily
//for and in connection with specific products or compilations that
//contain the covered work, unless you entered into that arrangement,
//or that patent license was granted, prior to 28 March 2007.
//
//  Nothing in this License shall be construed as excluding or limiting
//any implied license or other defenses to infringement that may
//otherwise be available to you under applicable patent law.
//
//  12. No Surrender of Others' Freedom.
//
//  If conditions are imposed on you (whether by court order, agreement or
//otherwise) that contradict the conditions of this License, they do not
//excuse you from the conditions of this License.  If you cannot convey a
//covered work so as to satisfy simultaneously your obligations under this
//License and any other pertinent obligations, then as a consequence you may
//not convey it at all.  For example, if you agree to terms that obligate you
//to collect a royalty for further conveying from those to whom you convey
//the Program, the only way you could satisfy both those terms and this
//License would be to refrain entirely from conveying the Program.
//
//  13. Use with the GNU Affero General Public License.
//
//  Notwithstanding any other provision of this License, you have
//permission to link or combine any covered work with a work licensed
//under version 3 of the GNU Affero General Public License into a single
//combined work, and to convey the resulting work.  The terms of this
//License will continue to apply to the part which is the covered work,
//but the special requirements of the GNU Affero General Public License,
//section 13, concerning interaction through a network will apply to the
//combination as such.
//
//  14. Revised Versions of this License.
//
//  The Free Software Foundation may publish revised and/or new versions of
//the GNU General Public License from time to time.  Such new versions will
//be similar in spirit to the present version, but may differ in detail to
//address new problems or concerns.
//
//  Each version is given a distinguishing version number.  If the
//Program specifies that a certain numbered version of the GNU General
//Public License "or any later version" applies to it, you have the
//option of following the terms and conditions either of that numbered
//version or of any later version published by the Free Software
//Foundation.  If the Program does not specify a version number of the
//GNU General Public License, you may choose any version ever published
//by the Free Software Foundation.
//
//  If the Program specifies that a proxy can decide which future
//versions of the GNU General Public License can be used, that proxy's
//public statement of acceptance of a version permanently authorizes you
//to choose that version for the Program.
//
//  Later license versions may give you additional or different
//permissions.  However, no additional obligations are imposed on any
//author or copyright holder as a result of your choosing to follow a
//later version.
//
//  15. Disclaimer of Warranty.
//
//  THERE IS NO WARRANTY FOR THE PROGRAM, TO THE EXTENT PERMITTED BY
//APPLICABLE LAW.  EXCEPT WHEN OTHERWISE STATED IN WRITING THE COPYRIGHT
//HOLDERS AND/OR OTHER PARTIES PROVIDE THE PROGRAM "AS IS" WITHOUT WARRANTY
//OF ANY KIND, EITHER EXPRESSED OR IMPLIED, INCLUDING, BUT NOT LIMITED TO,
//THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR
//PURPOSE.  THE ENTIRE RISK AS TO THE QUALITY AND PERFORMANCE OF THE PROGRAM
//IS WITH YOU.  SHOULD THE PROGRAM PROVE DEFECTIVE, YOU ASSUME THE COST OF
//ALL NECESSARY SERVICING, REPAIR OR CORRECTION.
//
//  16. Limitation of Liability.
//
//  IN NO EVENT UNLESS REQUIRED BY APPLICABLE LAW OR AGREED TO IN WRITING
//WILL ANY COPYRIGHT HOLDER, OR ANY OTHER PARTY WHO MODIFIES AND/OR CONVEYS
//THE PROGRAM AS PERMITTED ABOVE, BE LIABLE TO YOU FOR DAMAGES, INCLUDING ANY
//GENERAL, SPECIAL, INCIDENTAL OR CONSEQUENTIAL DAMAGES ARISING OUT OF THE
//USE OR INABILITY TO USE THE PROGRAM (INCLUDING BUT NOT LIMITED TO LOSS OF
//DATA OR DATA BEING RENDERED INACCURATE OR LOSSES SUSTAINED BY YOU OR THIRD
//PARTIES OR A FAILURE OF THE PROGRAM TO OPERATE WITH ANY OTHER PROGRAMS),
//EVEN IF SUCH HOLDER OR OTHER PARTY HAS BEEN ADVISED OF THE POSSIBILITY OF
//SUCH DAMAGES.
//
//  17. Interpretation of Sections 15 and 16.
//
//  If the disclaimer of warranty and limitation of liability provided
//above cannot be given local legal effect according to their terms,
//reviewing courts shall apply local law that most closely approximates
//an absolute waiver of all civil liability in connection with the
//Program, unless a warranty or assumption of liability accompanies a
//copy of the Program in return for a fee.
//
//                     END OF TERMS AND CONDITIONS
//
//            How to Apply These Terms to Your New Programs
//
//  If you develop a new program, and you want it to be of the greatest
//possible use to the public, the best way to achieve this is to make it
//free software which everyone can redistribute and change under these terms.
//
//  To do so, attach the following notices to the program.  It is safest
//to attach them to the start of each source file to most effectively
//state the exclusion of warranty; and each file should have at least
//the "copyright" line and a pointer to where the full notice is found.
//
//    <one line to give the program's name and a brief idea of what it does.>
//    Copyright (C) <year>  <name of author>
//
//    This program is free software: you can redistribute it and/or modify
//    it under the terms of the GNU General Public License as published by
//    the Free Software Foundation, either version 3 of the License, or
//    (at your option) any later version.
//
//    This program is distributed in the hope that it will be useful,
//    but WITHOUT ANY WARRANTY; without even the implied warranty of
//    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
//    GNU General Public License for more details.
//
//    You should have received a copy of the GNU General Public License
//    along with this program.  If not, see <http://www.gnu.org/licenses/>.
//
//Also add information on how to contact you by electronic and paper mail.
//
//  If the program does terminal interaction, make it output a short
//notice like this when it starts in an interactive mode:
//
//    <program>  Copyright (C) <year>  <name of author>
//    This program comes with ABSOLUTELY NO WARRANTY; for details type `show w'.
//    This is free software, and you are welcome to redistribute it
//    under certain conditions; type `show c' for details.
//
//The hypothetical commands `show w' and `show c' should show the appropriate
//parts of the General Public License.  Of course, your program's commands
//might be different; for a GUI interface, you would use an "about box".
//
//  You should also get your employer (if you work as a programmer) or school,
//if any, to sign a "copyright disclaimer" for the program, if necessary.
//For more information on this, and how to apply and follow the GNU GPL, see
//<http://www.gnu.org/licenses/>.
//
//  The GNU General Public License does not permit incorporating your program
//into proprietary programs.  If your program is a subroutine library, you
//may consider it more useful to permit linking proprietary applications with
//the library.  If this is what you want to do, use the GNU Lesser General
//Public License instead of this License.  But first, please read
//<http://www.gnu.org/philosophy/why-not-lgpl.html>.

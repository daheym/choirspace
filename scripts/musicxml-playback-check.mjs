import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { build } from "esbuild";
import * as alphaTab from "../public/alphatab/alphaTab.core.mjs";

async function run() {
  const modules = await build({
    bundle: true,
    entryPoints: [
      "lib/musicxml-playback/artifact.ts",
      "lib/musicxml-playback/analysis.ts",
      "lib/musicxml-playback/compiler.ts",
      "lib/musicxml-playback/eligibility.ts",
      "lib/musicxml-playback/measures.ts",
      "lib/musicxml-playback/mixer.ts",
      "lib/musicxml-playback/transport.ts",
      "lib/musicxml-playback/tempo.ts",
      "lib/musicxml-playback-spike/fixtures.ts",
    ],
    format: "esm",
    outdir: "out",
    platform: "node",
    plugins: [{
      name: "server-only-test-stub",
      setup(builder) {
        builder.onResolve({ filter: /^server-only$/ }, () => ({
          namespace: "server-only-test-stub",
          path: "server-only",
        }));
        builder.onLoad(
          { filter: /.*/, namespace: "server-only-test-stub" },
          () => ({ contents: "export {};", loader: "js" }),
        );
      },
    }],
    write: false,
  });
  const artifact = await importOutput(modules.outputFiles, "artifact.js");
  const analysis = await importOutput(modules.outputFiles, "analysis.js");
  const compiler = await importOutput(modules.outputFiles, "compiler.js");
  const eligibility = await importOutput(modules.outputFiles, "eligibility.js");
  const fixturesModule = await importOutput(modules.outputFiles, "fixtures.js");
  const measures = await importOutput(modules.outputFiles, "measures.js");
  const mixer = await importOutput(modules.outputFiles, "mixer.js");
  const transportModule = await importOutput(modules.outputFiles, "transport.js");
  const tempoModule = await importOutput(modules.outputFiles, "tempo.js");

  const results = new Map();
  for (const fixture of fixturesModule.musicXmlSpikeFixtures) {
    const result = compile(compiler, fixture.source, fixture.id);
    results.set(fixture.id, result);
    assert.equal(result.score.compatibility.playable, true, `${fixture.id}: playable`);
    assert.ok(result.score.parts.length > 0, `${fixture.id}: parts detected`);
    assert.ok(result.score.measureOccurrences.length > 0, `${fixture.id}: measures detected`);
    assert.equal(result.score.version, 1, `${fixture.id}: artifact version`);
    assert.equal(result.score.sourceFileId, `fixture-${fixture.id}`);
    assert.ok(result.metrics.artifactBytes > 0, `${fixture.id}: artifact serialized`);
  }

  const simple = results.get("a").score;
  assert.deepEqual(simple.parts.map((part) => part.displayName), ["Soprano", "Alto", "Tenor", "Bass"]);
  assert.deepEqual(simple.parts.map((part) => part.sourcePartId), ["S-voice", "A-voice", "T-voice", "B-voice"]);
  assert.ok(simple.parts.every((part) => part.id === part.sourcePartId), "source part IDs are stable primary identities");
  assert.ok(simple.parts.every((part) => part.role === "unspecified" && part.voiceGroupId === null), "no SATB mapping is guessed");
  assert.equal(measures.findMeasureOccurrence(simple, "4", 1).startScoreTime, simple.measureOccurrences[3].startScoreTime);

  const piano = results.get("b").score;
  assert.equal(piano.parts.length, 5, "SATB and piano keep five parts");
  assert.equal(piano.parts[4].staffCount, 2, "piano grand staff stays one part");
  assert.equal(piano.parts[4].displayName, "Piano / accompaniment");
  assert.equal(piano.parts[4].instrumentName, "Acoustic Grand Piano");

  const repeated = results.get("c").score;
  assert.deepEqual(
    repeated.measureOccurrences.map((measure) => `${measure.writtenMeasure}.${measure.occurrence}`),
    ["1.1", "2.1", "3.1", "1.2", "2.2", "4.1"],
  );
  near(repeated.duration, 12, "repeat-expanded duration");
  assert.equal(measures.findMeasureOccurrence(repeated, "1", 2).startScoreTime, 6);
  assert.deepEqual(
    measures.resolveMeasureOccurrenceRange(
      repeated,
      repeated.measureOccurrences[3].id,
      repeated.measureOccurrences[4].id,
    ),
    { endScoreTime: 10, startScoreTime: 6 },
  );
  assert.deepEqual(
    measures.resolveWrittenMeasureRange(repeated, 1, 2),
    { ok: false, reason: "ambiguous" },
    "written repeated ranges never silently select a pass",
  );
  assert.deepEqual(
    measures.writtenMeasureRangeCandidates(repeated, 1, 2).map((candidate) => ({
      end: candidate.endMeasureId,
      occurrence: candidate.occurrence,
      start: candidate.startMeasureId,
    })),
    [
      { end: "measure-2-occurrence-1", occurrence: 1, start: "measure-1-occurrence-1" },
      { end: "measure-2-occurrence-2", occurrence: 2, start: "measure-1-occurrence-2" },
    ],
    "ambiguous passages expose explicit user-selectable passes",
  );
  assert.equal(measures.resolveWrittenMeasureRange(simple, 2, 3).ok, true);

  const changingTempo = results.get("d").score;
  assert.deepEqual(changingTempo.tempoMap.map((event) => event.bpm), [120, 60]);
  near(changingTempo.duration, 12, "tempo-change duration");
  assert.ok(changingTempo.compatibility.warnings.includes("fermata_timing_simplified"));
  const quietEvents = changingTempo.parts[0].events.filter((event) => event.writtenMeasure === "1");
  const loudEvents = changingTempo.parts[0].events.filter((event) => event.writtenMeasure === "3");
  assert.ok(Math.max(...quietEvents.map((event) => event.velocity)) < Math.min(...loudEvents.map((event) => event.velocity)));
  assert.ok(quietEvents[0].durationTicks < quietEvents[1].durationTicks, "staccato is preserved");

  const complex = results.get("e").score;
  assert.deepEqual(complex.parts.map((part) => part.displayName), ["Upper Voices divisi", "Low Voices", "Continuo"]);
  assert.equal(complex.parts[0].voiceCount, 2);
  assert.equal(complex.parts[2].staffCount, 2);
  assert.equal(complex.measureOccurrences[0].writtenMeasure, "0", "pickup measure is preserved");
  assert.ok(complex.parts[1].events.some((event) => event.durationScoreTime > 6), "ties become one coherent event");

  const longSource = expandFixtureToLongScore(
    fixturesModule.musicXmlSpikeFixtures.find((fixture) => fixture.id === "b").source,
    10,
  );
  const heapBeforeLongCompile = process.memoryUsage().heapUsed;
  const longCompilation = compile(compiler, longSource, "long");
  const longHeapDelta = process.memoryUsage().heapUsed - heapBeforeLongCompile;
  assert.equal(longCompilation.score.compatibility.playable, true);
  assert.equal(longCompilation.score.measureOccurrences.length, 120);
  assert.equal(
    longCompilation.score.parts.reduce((count, part) => count + part.events.length, 0),
    2880,
  );

  const mapped = compiler.compileMusicXmlWithAlphaTab(
    fixturesModule.musicXmlSpikeFixtures.find((fixture) => fixture.id === "b").source,
    alphaTab,
    {
      mappings: {
        sop: { role: "voice", voiceGroupId: "soprano-group" },
        "piano-grand": { role: "accompaniment" },
      },
      sourceFileId: "mapped",
      sourceFileName: "mapped.musicxml",
      sourceRevision: "1",
    },
  ).score;
  assert.ok(mapped.parts.some((part) => part.sourcePartId === "sop"), `mapped source IDs: ${mapped.parts.map((part) => part.sourcePartId).join(", ")}`);
  assert.equal(mapped.parts.find((part) => part.sourcePartId === "sop").voiceGroupId, "soprano-group");
  assert.equal(mapped.parts.find((part) => part.sourcePartId === "piano-grand").role, "accompaniment");
  const selectedVoice = mixer.resolveMappedMusicXmlVoice(mapped.parts, "soprano-group");
  const preset = mixer.levelsForMusicXmlPreset(mapped.parts, selectedVoice, "my_voice_only");
  assert.equal(preset.sop.gain, 1);
  assert.ok(Object.entries(preset).filter(([id]) => id !== "sop").every(([, level]) => level.muted));
  const unmappedPreset = mixer.levelsForMusicXmlPreset(simple.parts, null, "all_voices");
  assert.ok(Object.values(unmappedPreset).every((level) => level.gain > 0), "manual mixing remains available without mapping");
  const ensembleParts = [...mapped.parts, { id: "ensemble", role: "ensemble", voiceGroupId: null }];
  for (const voice of ["soprano-group", "another-voice", null]) {
    for (const name of mixer.musicXmlMixerPresets) {
      const levels = mixer.levelsForMusicXmlPreset(ensembleParts, voice, name);
      assert.equal(levels.ensemble.muted, false, `${name}: Ensemble belongs to every voice`);
      assert.ok(levels.ensemble.gain > 0);
    }
  }
  const configuredTempo = tempoModule.musicXmlPlaybackTempoSettings({ musicxml_default_tempo_bpm: 60, musicxml_min_tempo_bpm: 40, musicxml_max_tempo_bpm: 180 });
  assert.deepEqual(configuredTempo, { defaultTempoBpm: 60, minTempoBpm: 40, maxTempoBpm: 180 });
  const baseBpm = simple.tempoMap[0].bpm;
  const initialTempo = tempoModule.resolveMusicXmlPlaybackTempo(baseBpm, configuredTempo);
  const tempoContext = new FakeAudioContext();
  const configuredPlayer = new transportModule.MusicXmlTransport(simple, {
    ...initialTempo,
    createAudioContext: () => tempoContext,
    setTimer: () => 1,
    clearTimer: () => undefined,
  });
  near(configuredPlayer.getSnapshot().tempoScale * baseBpm, 60, "saved starting BPM is exact even below 50% of the source");
  await configuredPlayer.play();
  tempoContext.currentTime = transportModule.musicXmlSchedulerDefaults.scheduleLeadSeconds + 1;
  near(configuredPlayer.getSnapshot().position, 60 / baseBpm, "audio clock advances at the configured starting BPM");
  configuredPlayer.pause();
  configuredPlayer.setTempoScale(0.001);
  near(configuredPlayer.getSnapshot().tempoScale * baseBpm, 40, "saved minimum BPM is enforced by the transport");
  configuredPlayer.setTempoScale(100);
  near(configuredPlayer.getSnapshot().tempoScale * baseBpm, 180, "saved maximum BPM is enforced by the transport");
  await configuredPlayer.dispose();
  const slowScore = compile(compiler, fixturesModule.musicXmlSpikeFixtures.find(fixture => fixture.id === "d").source.replaceAll('tempo="120"', 'tempo="40"').replaceAll('<per-minute>120</per-minute>', '<per-minute>40</per-minute>'), "slow-tempo").score;
  assert.equal(slowScore.tempoMap[0].bpm, 40);
  const fastPractice = new transportModule.MusicXmlTransport(slowScore, tempoModule.resolveMusicXmlPlaybackTempo(40, { defaultTempoBpm: 180, minTempoBpm: 60, maxTempoBpm: 200 }));
  near(fastPractice.getSnapshot().tempoScale * 40, 180, "saved starting tempo can exceed 200% of the source");
  fastPractice.setTempoScale(100);
  near(fastPractice.getSnapshot().tempoScale * 40, 200, "configured maximum can exceed the former percentage cap");
  await fastPractice.dispose();
  assert.equal(tempoModule.resolveMusicXmlPlaybackTempo(120, { defaultTempoBpm: 30, minTempoBpm: 70, maxTempoBpm: 90 }).defaultTempoBpm, 70);
  assert.equal(tempoModule.resolveMusicXmlPlaybackTempo(120, {}).initialTempoScale, 1, "unconfigured diagnostic player retains source tempo");

  const gateInput = {
    isAdmin: false,
    isMusicXmlPlayback: true,
    organizationId: "org-a",
    userId: "user-a",
  };
  assert.equal(eligibility.musicXmlPlaybackRolloutState(undefined), "general");
  assert.equal(eligibility.isMusicXmlPlaybackEligible(gateInput, { rollout: "disabled" }), false);
  assert.equal(eligibility.isMusicXmlPlaybackEligible(gateInput, { rollout: "general" }), true);
  assert.equal(eligibility.musicXmlPlaybackRolloutState("unknown"), "general");
  assert.equal(eligibility.isMusicXmlPlaybackEligible(
    { ...gateInput, isMusicXmlPlayback: false },
    { rollout: "general" },
  ), false);
  assert.equal(
    eligibility.musicXmlScoreFollowingRolloutState(undefined),
    "general",
  );
  assert.equal(
    eligibility.musicXmlScoreFollowingRolloutState("unknown"),
    "disabled",
  );
  assert.equal(
    eligibility.isMusicXmlScoreFollowingEligible(
      { isAdmin: false },
      { rollout: "disabled" },
    ),
    false,
  );
  assert.equal(
    eligibility.isMusicXmlScoreFollowingEligible(
      { isAdmin: true },
      { rollout: "admin_preview" },
    ),
    true,
  );
  assert.equal(
    eligibility.isMusicXmlScoreFollowingEligible(
      { isAdmin: false },
      { rollout: "admin_preview" },
    ),
    false,
  );
  assert.equal(
    eligibility.isMusicXmlScoreFollowingEligible(
      { isAdmin: false },
      { rollout: "general" },
    ),
    true,
  );

  const analysisRow = {
    compiler_version: simple.compilerVersion,
    detected_parts: [],
    piece_file_id: "file-a",
    organization_id: "org-a",
    source_revision: "revision-a",
    schema_version: simple.version,
  };
  assert.equal(analysis.isCurrentMusicXmlAnalysis(analysisRow, "revision-a"), true);
  assert.equal(analysis.isCurrentMusicXmlAnalysis([analysisRow], "revision-a"), true);
  assert.equal(analysis.isCurrentMusicXmlAnalysis(analysisRow, "revision-b"), false);
  assert.equal(
    analysis.musicXmlPlaybackAnalysisFromRelation([analysisRow]),
    analysisRow,
  );
  assert.equal(analysis.musicXmlPlaybackAnalysisFromRelation([]), null);
  assert.deepEqual(analysis.musicXmlMappingsForCompiler([
    {
      source_part_id: "cantus-x",
      source_revision: "revision-a",
      role: "voice",
      voice_group_id: "voice-custom",
    },
    {
      source_part_id: "piano-42",
      source_revision: "revision-a",
      role: "accompaniment",
      voice_group_id: null,
    },
    {
      source_part_id: "tutti",
      source_revision: "revision-a",
      role: "other",
      voice_group_id: null,
    },
    {
      source_part_id: "stale",
      source_revision: "revision-b",
      role: "voice",
      voice_group_id: "voice-stale",
    },
  ], "revision-a"), {
    "cantus-x": { role: "voice", voiceGroupId: "voice-custom" },
    "piano-42": { role: "accompaniment", voiceGroupId: null },
    "tutti": { role: "ensemble", voiceGroupId: null },
  });

  const repeatFixture = fixturesModule.musicXmlSpikeFixtures.find((fixture) => fixture.id === "c");
  const mismatchedSource = removeNavigationFromLastPart(repeatFixture.source);
  const mismatch = compile(compiler, mismatchedSource, "mismatch");
  assert.equal(mismatch.score.compatibility.playable, false);
  assert.ok(mismatch.score.compatibility.reasons.includes("part_timeline_mismatch"));

  const restOnlySource = fixturesModule.musicXmlSpikeFixtures
    .find((fixture) => fixture.id === "a")
    .source.replace(/<pitch>[\s\S]*?<\/pitch>/gu, "<rest/>");
  const restOnly = compile(compiler, restOnlySource, "rests");
  assert.equal(restOnly.score.compatibility.playable, false);
  assert.ok(restOnly.score.compatibility.reasons.includes("no_playable_events"));

  const mxl = compiler.compileMusicXmlWithAlphaTab("PK\u0003\u0004binary", alphaTab, {
    sourceFileId: "mxl",
    sourceFileName: "score.mxl",
    sourceRevision: "1",
  });
  assert.deepEqual(mxl.score.compatibility.reasons, ["unsupported_container"]);

  const corrupt = compile(compiler, "not MusicXML", "corrupt");
  assert.equal(corrupt.score.compatibility.playable, false);
  assert.ok(corrupt.score.compatibility.reasons.includes("corrupt_source"));

  artifact.clearSessionMusicXmlPlaybackArtifacts();
  artifact.writeSessionMusicXmlPlaybackArtifact(results.get("a"));
  assert.equal(artifact.readSessionMusicXmlPlaybackArtifact("fixture-a", "fixture-v1"), results.get("a"));
  artifact.writeSessionMusicXmlPlaybackArtifact({
    ...results.get("a"),
    score: { ...results.get("a").score, compilerVersion: "alphatab-1.8.3-choirspace-1" },
  });
  assert.equal(artifact.readSessionMusicXmlPlaybackArtifact("fixture-a", "fixture-v1"), null,
    "stale pre-pitch-fix compilation is never reused");
  assert.match(artifact.musicXmlPlaybackArtifactKey("fixture-a", "fixture-v1"), /^musicxml-playback\/v1\//u);

  await testTransport(transportModule, longCompilation.score);
  await testAudioRecovery(transportModule, simple);
  await testSounds(transportModule, simple);

  const [adminSource, cursorSource, memberSource, offlineMediaSource, offlineSavedSource, packageSource, practicePlayerSource, spikeSource, proxySource, serwistSource, viewerSource] = await Promise.all([
    readFile("components/admin/AdminContentReads.tsx", "utf8"),
    readFile("lib/musicxml-playback/cursor-synchronizer.ts", "utf8"),
    readFile("components/PieceMemberPreview.tsx", "utf8"),
    readFile("components/offline/OfflineMedia.tsx", "utf8"),
    readFile("components/offline/OfflineSavedPiece.tsx", "utf8"),
    readFile("package.json", "utf8"),
    readFile("components/MusicXmlPracticePlayer.tsx", "utf8"),
    readFile("components/MusicXmlPlaybackSpike.tsx", "utf8"),
    readFile("proxy.ts", "utf8"),
    readFile("serwist.config.js", "utf8"),
    readFile("components/MusicXmlViewer.tsx", "utf8"),
  ]);
  assert.match(adminSource, /file\.is_musicxml_playback[\s\S]*MusicXmlPracticePlayer/u, "admin real-piece preview is gated by file eligibility");
  assert.match(adminSource, /MusicXmlPracticePlayer[\s\S]*adminDiagnostics/u, "admin preview exposes bounded diagnostics");
  assert.match(memberSource, /isMusicXmlPlaybackEligible[\s\S]*MusicXmlPracticePlayer/u, "member score view uses the controlled production-player gate");
  assert.match(memberSource, /isMusicXmlScoreFollowingEligible[\s\S]*scoreFollowingEnabled/u, "member score following has an independent server gate");
  assert.match(memberSource, /initialWrittenRange[\s\S]*selectedMusicXmlPassage/u, "Guided Practice and Difficult Passage selection can initialize a native loop");
  assert.match(practicePlayerSource, /<MusicXmlViewer/u, "OSMD remains the independent renderer");
  assert.match(practicePlayerSource, /OsmdCursorSynchronizer[\s\S]*connect\(activeTransport\)/u, "the production player connects the native cursor only after score, render and transport are ready");
  assert.match(cursorSource, /CursorIgnoreRepetitions = true[\s\S]*iterator\.clone\(\)/u, "the cursor bridge indexes written checkpoints once");
  assert.match(cursorSource, /entry === this\.active[\s\S]*return false/u, "transport polling redraws only when the musical checkpoint changes");
  assert.match(cursorSource, /this\.osmd\.FollowCursor = enabled && !this\.scrollContainer/u, "embedded scores disable native ancestor scrolling");
  assert.match(packageSource, /"opensheetmusicdisplay": "2\.2\.0"/u, "OSMD production dependency is pinned exactly");
  assert.match(practicePlayerSource, /writtenMeasureRangeCandidates[\s\S]*ambiguousPassage/u, "ambiguous repeat ranges require explicit occurrence selection");
  assert.match(practicePlayerSource, /selectedManualPartId[\s\S]*choosePart/u, "unmapped scores expose manual My Voice selection");
  assert.match(practicePlayerSource, /PracticePlaybackControls/u, "MusicXML reuses the current responsive transport controls");
  assert.match(practicePlayerSource, /data-persistent-transport[\s\S]*adaptiveHeight/u, "the production player composes persistent transport before an adaptive score viewport");
  assert.match(practicePlayerSource, /data-persistent-transport[\s\S]*transportOnly[\s\S]*data-control="tempo"[\s\S]*data-control="volume"[\s\S]*data-control="sound"/u, "generated playback uses the mockup's transport, BPM, volume and sound control hierarchy");
  assert.match(practicePlayerSource, /sheetMusic[\s\S]*data-control="mixer-toggle"[\s\S]*data-mixer-panel[\s\S]*<MusicXmlViewer/u, "the mixer precedes notation");
  assert.doesNotMatch(practicePlayerSource, /data-control="score-follow"/u, "note following stays on without a toggle");
  assert.match(viewerSource, /renderedHeight > maxHeight \+ 16[\s\S]*data-score-layout/u, "rendered score height, not filename, selects bounded versus natural layout");
  assert.match(viewerSource, /touch-pan-y overflow-auto overscroll-contain/u, "long scores own a bounded touch-scroll viewport");
  assert.match(practicePlayerSource, /data-mixer-area="selected-voice"[\s\S]*data-mixer-area="other-voices"[\s\S]*data-mixer-area="accompaniment"/u, "MusicXML follows the current grouped Voice Mixer layout");
  assert.match(practicePlayerSource, /aria-orientation="vertical"/u, "MusicXML part levels use the current vertical mixer controls");
  assert.match(spikeSource, /type="file"[\s\S]*LocalFilePlayer/u, "the development harness accepts browser-local MusicXML files");
  assert.match(spikeSource, /URL\.createObjectURL\(file\)/u, "local MusicXML testing does not upload score bytes");
  assert.match(practicePlayerSource, /compileMusicXmlInBrowser/u, "playback uses the cancellable self-hosted worker");
  assert.match(serwistSource, /\/alphatab\/musicxml-compiler-worker\.js/u, "cold offline playback precaches the public worker");
  assert.match(offlineMediaSource, /OfflineMusicXmlPracticePlayer[\s\S]*useOfflineAssetUrl\(asset, allowRemote, "score"\)/u, "encrypted local-first source resolver can feed the production player");
  assert.match(offlineSavedSource, /productionMusicXmlIds[\s\S]*OfflineMusicXmlPracticePlayer/u, "eligible saved scores retain the local-first production player");
  assert.match(serwistSource, /additionalPrecacheEntries:[\s\S]*\/alphatab\/alphaTab\.mjs[\s\S]*\/alphatab\/alphaTab\.core\.mjs/u, "cold offline compilation precaches only the public local compiler runtime");
  assert.match(proxySource, /pathname === "\/dev\/musicxml-playback-spike"[\s\S]*NODE_ENV === "production"[\s\S]*status: 404/u);

  const summaries = [...results].map(([id, result]) => ({
    artifactBytes: result.metrics.artifactBytes,
    compileMilliseconds: Number(result.metrics.compileMilliseconds.toFixed(2)),
    durationSeconds: Number(result.score.duration.toFixed(3)),
    fixture: id,
    measures: result.score.measureOccurrences.length,
    noteEvents: result.score.parts.reduce((count, part) => count + part.events.length, 0),
    parseMilliseconds: Number(result.metrics.parseMilliseconds.toFixed(2)),
    parts: result.score.parts.length,
    sourceBytes: result.metrics.sourceBytes,
  }));
  console.table(summaries);
  console.table([{
    artifactBytes: longCompilation.metrics.artifactBytes,
    compileMilliseconds: Number(longCompilation.metrics.compileMilliseconds.toFixed(2)),
    durationSeconds: Number(longCompilation.score.duration.toFixed(3)),
    heapDeltaBytes: longHeapDelta,
    measures: longCompilation.score.measureOccurrences.length,
    noteEvents: longCompilation.score.parts.reduce((count, part) => count + part.events.length, 0),
    parseMilliseconds: Number(longCompilation.metrics.parseMilliseconds.toFixed(2)),
    sourceBytes: longCompilation.metrics.sourceBytes,
  }]);
  console.log("PASS production MusicXML playback: normalized compiler, fail-closed repeats, bounded transport, mixer mappings/presets, native measure loops, cache identity and admin gating");
}

function compile(compiler, source, id) {
  return compiler.compileMusicXmlWithAlphaTab(source, alphaTab, {
    sourceFileId: `fixture-${id}`,
    sourceFileName: `${id}.musicxml`,
    sourceRevision: "fixture-v1",
  });
}

async function testTransport(transportModule, score) {
  const context = new FakeAudioContext();
  const timers = [];
  const transport = new transportModule.MusicXmlTransport(score, {
    clearTimer: (timer) => {
      const index = timers.findIndex((entry) => entry.id === timer);
      if (index >= 0) timers.splice(index, 1);
    },
    createAudioContext: () => context,
    lookAheadIntervalMs: 25,
    scheduleLeadSeconds: 0.01,
    scheduleWindowSeconds: 0.3,
    setTimer: (callback, milliseconds) => {
      const id = Symbol("timer");
      timers.push({ callback, id, milliseconds });
      return id;
    },
  });
  await transport.play();
  assert.equal(transport.getSnapshot().status, "playing");
  const totalEvents = score.parts.reduce((count, part) => count + part.events.length, 0);
  assert.ok(context.oscillators.length < totalEvents, "initial scheduling is bounded, not whole-score");
  const firstStarts = context.oscillators.map((oscillator) => oscillator.startTime);
  assert.equal(new Set(firstStarts).size, 1, "all first part events share one clock boundary");

  const initialCount = context.oscillators.length;
  context.currentTime = 0.6;
  runNextTimer(timers);
  assert.ok(context.oscillators.length > initialCount, "look-ahead window advances");
  assert.ok(context.oscillators.slice(initialCount).every((node) => node.startTime >= 0.6),
    "a delayed scheduler restarts at the current audio clock, never in the past");
  assert.equal(timers.length, 1, "scheduler recovery retains one timer");
  context.currentTime = 1.01;
  transport.pause();
  near(transport.getSnapshot().position, 1, "pause captures position");
  assert.ok(context.oscillators.every((oscillator) => oscillator.stopped), "pause stops all active/future voices");

  transport.seek(4);
  near(transport.getSnapshot().position, 4, "seek resolves position");
  await transport.play();
  const countBeforeTempo = context.oscillators.length;
  transport.setTempoScale(0.75);
  assert.equal(transport.getSnapshot().tempoScale, 0.75);
  assert.equal(transport.getSnapshot().volume, 0.5);
  const defaultMasterGain = context.gains[0].gain.value;
  transport.setVolume(0.25);
  assert.equal(transport.getSnapshot().volume, 0.25);
  near(context.gains[0].gain.value, defaultMasterGain / 2, "master volume changes the complete generated mix");
  const expectedFrequencies = new Set(score.parts.flatMap((part) => part.events.map((event) => 440 * 2 ** ((event.pitch - 69) / 12))));
  assert.ok(context.oscillators.slice(countBeforeTempo).every((oscillator) => expectedFrequencies.has(oscillator.frequency.value)), "tempo changes never alter pitch");

  transport.setPartGain(score.parts[0].id, 0.31);
  transport.setPartMuted(score.parts[0].id, true);
  assert.deepEqual(transport.getSnapshot().partLevels[score.parts[0].id], { gain: 0.31, muted: true });
  assert.deepEqual(transport.getSnapshot().partLevels[score.parts[1].id], { gain: 0.72, muted: false });

  const loop = {
    startScoreTime: score.measureOccurrences[1].startScoreTime,
    endScoreTime: score.measureOccurrences[2].endScoreTime,
  };
  transport.setLoop(loop);
  assert.deepEqual(transport.getSnapshot().loop, loop);
  for (let index = 0; index < 25; index += 1) {
    context.currentTime += 0.1;
    runNextTimer(timers);
  }
  assert.equal(timers.length, 1, "looping retains one bounded scheduler timer");
  transport.clearLoop();
  await transport.dispose();
  assert.equal(context.closeCount, 1);
  assert.equal(transport.getSnapshot().status, "disposed");
}

async function testAudioRecovery({ MusicXmlTransport }, score) {
  for (const failure of ["reject", "suspended", "timeout"]) {
    const contexts = [];
    const transport = new MusicXmlTransport(score, {
      audioStartTimeoutMs: 10,
      createAudioContext: () => {
        const context = new FakeAudioContext();
        if (!contexts.length) context.resume = () => failure === "reject"
          ? Promise.reject(new Error("device unavailable"))
          : failure === "timeout" ? new Promise(() => {}) : Promise.resolve();
        contexts.push(context);
        return context;
      },
    });
    await transport.play();
    assert.equal(transport.getSnapshot().status, "paused", `${failure}: retry remains enabled`);
    assert.equal(transport.getSnapshot().error, "audio_context");
    assert.equal(contexts[0].closeCount, 1, `${failure}: broken context discarded`);
    assert.equal(contexts[0].oscillators.length, 0);
    await transport.play();
    assert.equal(transport.getSnapshot().isPlaying, true, `${failure}: fresh-context retry plays`);
    assert.equal(transport.getSnapshot().error, null);
    await transport.dispose();
  }

  for (const action of ["pause", "stop", "dispose", "handleLifecycleInterruption"]) {
    const context = new FakeAudioContext();
    let resume;
    context.resume = () => new Promise((resolve) => { resume = resolve; });
    const transport = new MusicXmlTransport(score, { createAudioContext: () => context });
    const pending = transport.play();
    await transport.play(); // Repeated Play must not create a second startup.
    await transport[action]();
    await pending; // Cancellation resolves even if the browser never resumes.
    context.state = "running";
    resume();
    await Promise.resolve();
    assert.equal(context.oscillators.length, 0, `${action}: late resume cannot start old playback`);
    assert.equal(transport.getSnapshot().isPlaying, false);
    await transport.dispose();
  }

  for (const sound of ["warm", "organ", "piano"]) {
    const contexts = [];
    const media = [];
    const order = [];
    const transport = new MusicXmlTransport(score, {
      isAppleMobileDevice: () => true,
      createAudioContext: () => {
        const context = new FakeAudioContext();
        context.resume = async () => { order.push("resume"); context.state = "running"; };
        contexts.push(context);
        return context;
      },
      createMediaElement: () => {
        const element = new FakeMediaElement();
        element.play = async () => { order.push("media.play"); element.paused = false; };
        media.push(element);
        return element;
      },
    });
    transport.setSound(sound);
    const pending = transport.play();
    assert.deepEqual(order, ["resume", "media.play"], "both start synchronously in the Play gesture");
    await pending;
    assert.equal(media[0].srcObject, contexts[0].mediaDestination.stream);
    assert.deepEqual(contexts[0].compressors[0].connections, [contexts[0].mediaDestination],
      "Apple carries the actual mix through one media output, without doubled desktop output");
    assert.equal(media[0].disableRemotePlayback, true);
    transport.setPartGain(score.parts[0].id, 0.24);
    transport.setPartMuted(score.parts[1].id, true);
    contexts[0].currentTime = 1;
    transport.handleLifecycleInterruption();
    const position = transport.getSnapshot().position;
    assert.equal(transport.getSnapshot().isPlaying, false);
    assert.equal(media[0].srcObject, null);
    assert.equal(contexts[0].mediaDestination.ended, true);
    await transport.play();
    assert.equal(contexts.length, 2);
    assert.equal(transport.getSnapshot().sound, sound, "sound survives Apple context recovery");
    assert.ok(sound === "piano" ? contexts[1].bufferSources.length > 0 : contexts[1].oscillators.length > 0);
    near(transport.getSnapshot().position, position, "recovery preserves position");
    assert.equal(transport.getSnapshot().partLevels[score.parts[0].id].gain, 0.24);
    assert.equal(transport.getSnapshot().partLevels[score.parts[1].id].muted, true);
    media[1].pause();
    media[1].onpause();
    assert.equal(transport.getSnapshot().error, "audio_context");
    await transport.dispose();
  }

  const brokenMedia = new FakeMediaElement();
  brokenMedia.play = () => Promise.reject(new Error("media output blocked"));
  const failed = new MusicXmlTransport(score, {
    createAudioContext: () => new FakeAudioContext(),
    createMediaElement: () => brokenMedia,
    isAppleMobileDevice: () => true,
  });
  await failed.play();
  assert.equal(failed.getSnapshot().isPlaying, false, "running context with failed media is not success");
  assert.equal(failed.getSnapshot().error, "audio_context");
  await failed.dispose();
}

async function testSounds({ MusicXmlTransport }, score) {
  const context = new FakeAudioContext();
  const player = new MusicXmlTransport(score, { createAudioContext: () => context });
  await player.play();
  context.currentTime = 0.13;
  const position = player.getSnapshot().position;
  player.setSound("piano");
  near(player.getSnapshot().position, position, "changing sound preserves score position");
  assert.ok(context.oscillators.every(node => node.stopped && node.connections.length === 0));
  assert.ok(context.bufferSources.length > 0, "piano is sampled, not a renamed oscillator");
  const sample = context.bufferSources[0];
  assert.ok(sample.startOffset > 0, "resuming an active piano note preserves sample age");
  assert.ok(sample.buffer.getChannelData(0).some(value => Math.abs(value) > 0.1));
  player.setTempoScale(0.75);
  assert.equal(context.bufferSources.at(-score.parts.length).playbackRate.value, sample.playbackRate.value,
    "piano pitch is independent of practice tempo");
  player.setSound("organ");
  assert.ok(context.bufferSources.every(node => node.stopped && node.connections.length === 0));
  assert.ok(context.oscillators.at(-1).wave, "organ uses the shared harmonic wave");
  player.pause();
  player.setSound("warm");
  assert.equal(player.getSnapshot().isPlaying, false, "changing sound while paused does not start playback");
  await player.play();
  assert.equal(context.oscillators.at(-1).type, "triangle");
  await player.dispose();
}

function removeNavigationFromLastPart(source) {
  const matches = [...source.matchAll(/<part(?=\s|>)[^>]*>[\s\S]*?<\/part>/gu)];
  const last = matches.at(-1);
  assert.ok(last);
  const replacement = last[0]
    .replace(/<repeat\b[^>]*\/>/gu, "")
    .replace(/<ending\b[^>]*\/>/gu, "");
  return source.slice(0, last.index) + replacement + source.slice(last.index + last[0].length);
}

function expandFixtureToLongScore(source, copies) {
  return source.replace(
    /<part(?=\s|>)([^>]*)>([\s\S]*?)<\/part>/gu,
    (_part, attributes, body) => {
      const measures = [...body.matchAll(/<measure\b[^>]*>[\s\S]*?<\/measure>/gu)].map(
        (match) => match[0],
      );
      let writtenMeasure = 0;
      const expanded = Array.from({ length: copies }, () =>
        measures.map((measure) => {
          writtenMeasure += 1;
          return measure.replace(
            /<measure\b[^>]*>/u,
            `<measure number="${writtenMeasure}">`,
          );
        }).join(""),
      ).join("");
      return `<part${attributes}>${expanded}</part>`;
    },
  );
}

function runNextTimer(timers) {
  const timer = timers.shift();
  assert.ok(timer, "scheduler timer exists");
  timer.callback();
}

function near(actual, expected, message) {
  assert.ok(Math.abs(actual - expected) < 0.03, `${message}: ${actual} != ${expected}`);
}

async function importOutput(outputFiles, filename) {
  const output = outputFiles.find((file) => file.path.replaceAll("\\", "/").endsWith(`/${filename}`));
  assert.ok(output, `Missing bundled output: ${filename}`);
  return import(`data:text/javascript;base64,${Buffer.from(output.text).toString("base64")}`);
}

class FakeAudioParam {
  value = 0;
  exponentialRampToValueAtTime(value) { this.value = value; }
  setTargetAtTime(value) { this.value = value; }
  setValueAtTime(value) { this.value = value; }
}
class FakeNode {
  connections = [];
  connect(node) { this.connections.push(node); return node; }
  disconnect() { this.connections = []; }
}
class FakeGainNode extends FakeNode { gain = new FakeAudioParam(); }
class FakeCompressorNode extends FakeNode {
  attack = new FakeAudioParam(); knee = new FakeAudioParam(); ratio = new FakeAudioParam(); release = new FakeAudioParam(); threshold = new FakeAudioParam();
}
class FakeOscillatorNode extends FakeNode {
  frequency = new FakeAudioParam(); onended = null; startTime = null; stopTime = null; stopped = false; type = "sine";
  start(time) { this.startTime = time; }
  stop(time) { this.stopTime = time ?? 0; this.stopped = true; }
  setPeriodicWave(wave) { this.wave = wave; }
}
class FakeBufferSource extends FakeNode {
  playbackRate = new FakeAudioParam(); stopped = false;
  start(time, offset) { this.startTime = time; this.startOffset = offset; }
  stop() { this.stopped = true; }
}
class FakeAudioContext {
  bufferSources = [];
  createBuffer(_channels, length, sampleRate) {
    const data = new Float32Array(length);
    return { length, sampleRate, getChannelData: () => data };
  }
  createBufferSource() { const node = new FakeBufferSource(); this.bufferSources.push(node); return node; }
  createPeriodicWave(real, imaginary) { return { real, imaginary }; }
  closeCount = 0; currentTime = 0; destination = new FakeNode(); gains = []; oscillators = []; compressors = []; state = "suspended";
  createDynamicsCompressor() { const node = new FakeCompressorNode(); this.compressors.push(node); return node; }
  createMediaStreamDestination() {
    const node = new FakeNode();
    node.ended = false;
    node.stream = { getTracks: () => [{ stop: () => { node.ended = true; } }] };
    this.mediaDestination = node;
    return node;
  }
  createGain() { const gain = new FakeGainNode(); this.gains.push(gain); return gain; }
  createOscillator() { const oscillator = new FakeOscillatorNode(); this.oscillators.push(oscillator); return oscillator; }
  async close() { this.closeCount += 1; this.state = "closed"; }
  async resume() { this.state = "running"; }
}

class FakeMediaElement {
  paused = true;
  srcObject = null;
  onpause = null;
  onerror = null;
  async play() { this.paused = false; }
  pause() { this.paused = true; }
  setAttribute() {}
  removeAttribute() {}
  load() {}
}

await run();

import assert from "node:assert/strict";
import { unlink } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json" with { type: "json" };

const bundledLogic = await build({
  bundle: true,
  entryPoints: ["lib/practice-audio-loop.ts", "lib/measure-maps.ts"],
  format: "esm",
  outdir: "out",
  platform: "node",
  sourcemap: false,
  write: false,
});

const loopModule = await importOutput(bundledLogic.outputFiles, "practice-audio-loop.js");
const measureMapModule = await importOutput(bundledLogic.outputFiles, "measure-maps.js");
const {
  advanceLoopControl,
  clearPlayerLoop,
  createBarLoopState,
  createInitialLoopState,
  formatLoopBarReference,
  hasLoopData,
  hasValidMeasureMap,
  isLoopActive,
  setPlayerLoopEnabled,
  setQuickLoopEnd,
  setQuickLoopStart,
  shouldBypassLoopAfterSeek,
  stepLoopBarValue,
  stopTargetTime,
  tempoPercentToPlaybackRate,
} = loopModule;
const {
  measureMapSpreadsheetRowsToCsv,
  parseMeasureMapCsv,
  resolveMeasureRangeToLoop,
} = measureMapModule;

const emptyLoop = createInitialLoopState(null, null);
assert.equal(isLoopActive(emptyLoop), false);
assert.equal(hasLoopData(emptyLoop), false);
assert.equal(stopTargetTime(emptyLoop), 0);

const quickStart = setQuickLoopStart(emptyLoop, 8);
assert.equal(quickStart.startTime, 8);
assert.equal(quickStart.endTime, null);
assert.equal(stopTargetTime(quickStart), 0);

const invalidQuickEnd = setQuickLoopEnd(quickStart, 7);
assert.equal(invalidQuickEnd.valid, false);
assert.deepEqual(invalidQuickEnd.state, quickStart);

const validQuickEnd = setQuickLoopEnd(quickStart, 18);
assert.equal(validQuickEnd.valid, true);
assert.equal(isLoopActive(validQuickEnd.state), true);
assert.equal(validQuickEnd.state.source, "quick");
assert.equal(stopTargetTime(validQuickEnd.state), 8);
assert.equal(shouldBypassLoopAfterSeek(validQuickEnd.state, 7), false);
assert.equal(shouldBypassLoopAfterSeek(validQuickEnd.state, 18), false);
assert.equal(shouldBypassLoopAfterSeek(validQuickEnd.state, 18.1), true);
assert.equal(shouldBypassLoopAfterSeek(validQuickEnd.state, 30), true);

const disabledQuickLoop = setPlayerLoopEnabled(validQuickEnd.state, false);
assert.equal(isLoopActive(disabledQuickLoop), false);
assert.equal(disabledQuickLoop.startTime, 8);
assert.equal(disabledQuickLoop.endTime, 18);
assert.equal(disabledQuickLoop.source, "quick");
assert.equal(stopTargetTime(disabledQuickLoop), 0);
assert.equal(shouldBypassLoopAfterSeek(disabledQuickLoop, 30), false);

const reenabledQuickLoop = setPlayerLoopEnabled(disabledQuickLoop, true);
assert.equal(isLoopActive(reenabledQuickLoop), true);
assert.equal(stopTargetTime(reenabledQuickLoop), 8);

const hiddenActiveLoop = advanceLoopControl(validQuickEnd.state, true);
assert.equal(hiddenActiveLoop.panelOpen, false);
assert.equal(isLoopActive(hiddenActiveLoop.state), true);
assert.equal(hiddenActiveLoop.state.startTime, 8);
assert.equal(hiddenActiveLoop.state.endTime, 18);

const disabledSavedLoop = advanceLoopControl(
  hiddenActiveLoop.state,
  hiddenActiveLoop.panelOpen,
);
assert.equal(disabledSavedLoop.panelOpen, false);
assert.equal(isLoopActive(disabledSavedLoop.state), false);
assert.equal(disabledSavedLoop.state.startTime, 8);
assert.equal(disabledSavedLoop.state.endTime, 18);

const reopenedActiveLoop = advanceLoopControl(
  disabledSavedLoop.state,
  disabledSavedLoop.panelOpen,
);
assert.equal(reopenedActiveLoop.panelOpen, true);
assert.equal(isLoopActive(reopenedActiveLoop.state), true);

const emptySetupPanel = advanceLoopControl(emptyLoop, false);
assert.equal(emptySetupPanel.panelOpen, true);
assert.equal(isLoopActive(emptySetupPanel.state), false);
const closedEmptySetupPanel = advanceLoopControl(
  emptySetupPanel.state,
  emptySetupPanel.panelOpen,
);
assert.equal(closedEmptySetupPanel.panelOpen, false);
assert.equal(isLoopActive(closedEmptySetupPanel.state), false);

const mapEntries = [
  mapEntry({ playIndex: 1, internalMeasure: 12, startSeconds: 8, endSeconds: 13 }),
  mapEntry({ playIndex: 2, internalMeasure: 13, startSeconds: 13, endSeconds: 18 }),
  mapEntry({ playIndex: 3, internalMeasure: 14, startSeconds: 18, endSeconds: 23 }),
];
const approximateBoundaryRange =
  measureMapModule.approximateMeasureRangeForTimes({
    mapEntries,
    startSeconds: 13,
    endSeconds: 13,
  });
assert.equal(approximateBoundaryRange.start.measure, 13);
assert.equal(approximateBoundaryRange.end.measure, 12);

const edgeMapEntries = [
  mapEntry({
    playIndex: 1,
    internalMeasure: 1,
    startSeconds: 1,
    endSeconds: 4,
  }),
  mapEntry({
    playIndex: 2,
    internalMeasure: 2,
    startSeconds: 4,
    endSeconds: 7,
  }),
  mapEntry({
    playIndex: 3,
    internalMeasure: 3,
    startSeconds: 7,
    endSeconds: 10,
  }),
  mapEntry({
    playIndex: 4,
    internalMeasure: 4,
    startSeconds: 10,
    endSeconds: 13,
  }),
];
const approximateOuterEdgeRange =
  measureMapModule.approximateMeasureRangeForTimes({
    mapEntries: edgeMapEntries,
    startSeconds: 0,
    endSeconds: 14,
  });
assert.equal(approximateOuterEdgeRange.start.measure, 1);
assert.equal(approximateOuterEdgeRange.end.measure, 4);

const approximateInternalGapRange =
  measureMapModule.approximateMeasureRangeForTimes({
    mapEntries: [
      edgeMapEntries[0],
      mapEntry({
        playIndex: 2,
        internalMeasure: 2,
        startSeconds: 5,
        endSeconds: 8,
      }),
    ],
    startSeconds: 4.5,
    endSeconds: 4.5,
  });
assert.equal(approximateInternalGapRange.start, null);
assert.equal(approximateInternalGapRange.end, null);

assert.equal(hasValidMeasureMap(mapEntries), true);
assert.equal(hasValidMeasureMap([]), false);
assert.equal(
  hasValidMeasureMap([
    mapEntry({
      playIndex: 1,
      internalMeasure: 12,
      startSeconds: null,
      endSeconds: null,
    }),
  ]),
  false,
);

const minimalMap = parseMeasureMapCsv(`bar,time
1,0
2,0:03.5
1,0:07
END,10.25`, {
  timestampOffsetSeconds: 1,
});
assert.deepEqual(minimalMap.errors, []);
assert.deepEqual(minimalMap.warnings, []);
assert.equal(minimalMap.metadata.format, "minimal");
assert.equal(minimalMap.metadata.exportType, null);
assert.deepEqual(
  minimalMap.entries.map((entry) => ({
    playIndex: entry.playIndex,
    bar: entry.internalMeasure,
    occurrence: entry.occurrence,
    start: entry.startSeconds,
    end: entry.endSeconds,
    duration: entry.durationSeconds,
    review: entry.needsReview,
  })),
  [
    { playIndex: 1, bar: 1, occurrence: 1, start: 0, end: 3.5, duration: 3.5, review: false },
    { playIndex: 2, bar: 2, occurrence: 1, start: 3.5, end: 7, duration: 3.5, review: false },
    { playIndex: 3, bar: 1, occurrence: 2, start: 7, end: 10.25, duration: 3.25, review: false },
  ],
);

const minimalMapWithoutEnd = parseMeasureMapCsv(`bar;time
1;0
2;3,5
3;7`);
assert.deepEqual(minimalMapWithoutEnd.errors, []);
assert.equal(minimalMapWithoutEnd.entries.at(-1).endSeconds, null);
assert.equal(minimalMapWithoutEnd.entries.at(-1).needsReview, true);
assert.match(minimalMapWithoutEnd.warnings.join("\n"), /END is missing/);

const invalidSingleBarMinimalMap = parseMeasureMapCsv(`bar,time
1,0`);
assert.match(
  invalidSingleBarMinimalMap.errors.join("\n"),
  /one-bar minimal map needs an END row/,
);

const xlsxConvertedCsv = measureMapSpreadsheetRowsToCsv([
  ["bar", "time"],
  [1, new Date(Date.UTC(1899, 11, 30, 0, 0, 2, 500))],
  ["END", new Date(Date.UTC(1899, 11, 30, 0, 0, 5))],
]);
const xlsxConvertedMap = parseMeasureMapCsv(xlsxConvertedCsv);
assert.deepEqual(xlsxConvertedMap.errors, []);
assert.equal(xlsxConvertedMap.entries[0].startSeconds, 2.5);
assert.equal(xlsxConvertedMap.entries[0].endSeconds, 5);

const pluginMap = parseMeasureMapCsv(`export_type,playback_event_map
play_index,internal_measure,external_measure,occurrence,start_seconds,end_seconds,duration_seconds,needs_review
1,1,1,1,0,3.5,3.5,false`, {
  timestampOffsetSeconds: 1,
});
assert.deepEqual(pluginMap.errors, []);
assert.equal(pluginMap.metadata.format, "plugin");
assert.equal(pluginMap.metadata.exportTypeIssue, null);
assert.equal(pluginMap.entries[0].startSeconds, 1);
assert.equal(pluginMap.entries[0].endSeconds, 4.5);

const unexpectedPluginMapCsv = `export_type,tempo_map
play_index,internal_measure,external_measure,occurrence,start_seconds,end_seconds,duration_seconds,needs_review
1,1,1,1,0,3.5,3.5,false`;
const blockedUnexpectedPluginMap = parseMeasureMapCsv(unexpectedPluginMapCsv);
assert.equal(blockedUnexpectedPluginMap.metadata.exportTypeIssue, "unexpected");
assert.match(
  blockedUnexpectedPluginMap.errors.join("\n"),
  /export_type must be playback_event_map/,
);
const confirmedUnexpectedPluginMap = parseMeasureMapCsv(unexpectedPluginMapCsv, {
  allowUnexpectedExportType: true,
});
assert.deepEqual(confirmedUnexpectedPluginMap.errors, []);
assert.match(
  confirmedUnexpectedPluginMap.warnings.join("\n"),
  /Import allowed by admin confirmation/,
);

const missingPluginExportTypeCsv = `play_index,internal_measure,external_measure,occurrence,start_seconds,end_seconds,duration_seconds,needs_review
1,1,1,1,0,3.5,3.5,false`;
const blockedMissingPluginExportType = parseMeasureMapCsv(
  missingPluginExportTypeCsv,
);
assert.equal(blockedMissingPluginExportType.metadata.exportTypeIssue, "missing");
assert.match(
  blockedMissingPluginExportType.errors.join("\n"),
  /export_type is missing/,
);
const confirmedMissingPluginExportType = parseMeasureMapCsv(
  missingPluginExportTypeCsv,
  { allowUnexpectedExportType: true },
);
assert.deepEqual(confirmedMissingPluginExportType.errors, []);

const resolvedBarLoop = resolveMeasureRangeToLoop({
  mapEntries,
  startMeasure: 12,
  endMeasure: 13,
  startOccurrence: 1,
  endOccurrence: 1,
});
assert.equal(resolvedBarLoop.startSeconds, 8);
assert.equal(resolvedBarLoop.endSeconds, 18);

const barLoop = createBarLoopState({
  startTime: resolvedBarLoop.startSeconds,
  endTime: resolvedBarLoop.endSeconds,
  startBar: 12,
  endBar: 13,
});
assert.ok(barLoop);
assert.equal(barLoop.source, "bars");
assert.equal(barLoop.startOccurrence, 1);
assert.equal(barLoop.endOccurrence, 1);
assert.equal(stopTargetTime(barLoop), 8);
const disabledBarLoop = setPlayerLoopEnabled(barLoop, false);
assert.equal(isLoopActive(disabledBarLoop), false);
assert.equal(disabledBarLoop.startBar, 12);
assert.equal(disabledBarLoop.endBar, 13);
assert.equal(stopTargetTime(disabledBarLoop), 0);

const invalidBarOrder = resolveMeasureRangeToLoop({
  mapEntries,
  startMeasure: 14,
  endMeasure: 12,
  startOccurrence: 1,
  endOccurrence: 1,
});
assert.equal(invalidBarOrder.startSeconds, null);
assert.equal(invalidBarOrder.endSeconds, null);

const missingBar = resolveMeasureRangeToLoop({
  mapEntries,
  startMeasure: 12,
  endMeasure: 99,
  startOccurrence: 1,
  endOccurrence: 1,
});
assert.equal(missingBar.endSeconds, null);

const quickReplacement = setQuickLoopStart(barLoop, 9);
assert.equal(quickReplacement.source, "quick");
assert.equal(quickReplacement.startBar, null);
assert.equal(quickReplacement.endBar, null);
assert.equal(quickReplacement.startTime, 9);

const clearedLoop = clearPlayerLoop();
assert.equal(isLoopActive(clearedLoop), false);
assert.equal(hasLoopData(clearedLoop), false);
assert.equal(stopTargetTime(clearedLoop), 0);
assert.equal(isLoopActive(setPlayerLoopEnabled(quickStart, true)), false);
assert.equal(tempoPercentToPlaybackRate(60), 0.6);
assert.equal(tempoPercentToPlaybackRate(100), 1);
assert.equal(tempoPercentToPlaybackRate(120), 1.2);
assert.equal(stepLoopBarValue("4.5", 1), "5.5");
assert.equal(stepLoopBarValue("4.5", -1), "3.5");
assert.equal(stepLoopBarValue("1", -1), "1");
assert.equal(stepLoopBarValue("", 1), "1");
assert.equal(formatLoopBarReference(2, 1, false), "2");
assert.equal(formatLoopBarReference(10, 1, true), "10[1]");
assert.equal(formatLoopBarReference(10.5, 2, true), "10.5[2]");
assert.equal(measureMapModule.isSupportedLoopMeasure(4.5), true);
assert.equal(measureMapModule.isSupportedLoopMeasure(4.25), false);

const componentBundlePath = ".practice-audio-player-test-bundle.mjs";

try {
  await build({
    bundle: true,
    entryPoints: ["components/PracticeAudioPlayer.tsx"],
    format: "esm",
    outfile: componentBundlePath,
    packages: "external",
    platform: "node",
    sourcemap: false,
  });

  const { PracticeAudioPlayer } = await import(
    `${pathToFileURL(componentBundlePath).href}?test=${Date.now()}`
  );
  const renderPlayer = (props = {}) =>
    renderToStaticMarkup(
      createElement(
        NextIntlClientProvider,
        {
          locale: "en",
          messages,
          now: new Date(0),
          onError: () => undefined,
          timeZone: "UTC",
        },
        createElement(PracticeAudioPlayer, {
          src: "https://example.com/practice.mp3",
          title: "Practice track",
          ...props,
        }),
      ),
    );

  const collapsedMarkup = renderPlayer();
  assert.match(renderPlayer({ defaultPlaybackRate: 0.8 }), /<option value="80" selected="">80%<\/option>/);
  assertControlOrder(collapsedMarkup);
  assert.match(
    collapsedMarkup,
    /class="sr-only sm:not-sr-only[^"]*" data-desktop-only-label="tempo"/,
  );
  assert.doesNotMatch(collapsedMarkup, /Loop settings/);
  assert.doesNotMatch(collapsedMarkup, /Set A/);
  assert.doesNotMatch(collapsedMarkup, /Set B/);
  assert.doesNotMatch(collapsedMarkup, /Go to A/);
  assert.doesNotMatch(collapsedMarkup, /Loop A-B/);
  assert.doesNotMatch(collapsedMarkup, /data-loop-reset-icon/);
  assert.match(collapsedMarkup, /aria-label="Loop off"/);
  assert.match(collapsedMarkup, /aria-pressed="false"/);
  assert.match(collapsedMarkup, /data-loop-control-state="off"/);
  assert.match(collapsedMarkup, /data-loop-markers-visible="false"/);

  const activeMarkup = renderPlayer({ loopStart: 8, loopEnd: 18 });
  assertControlOrder(activeMarkup);
  assert.match(activeMarkup, /aria-expanded="true"/);
  assert.match(activeMarkup, /aria-label="Loop on, controls shown"/);
  assert.match(activeMarkup, /aria-pressed="true"/);
  assert.match(activeMarkup, /data-loop-control-state="on-open"/);
  assert.match(activeMarkup, /data-loop-markers-visible="true"/);
  assert.match(activeMarkup, /data-loop-active-indicator/);
  assert.match(activeMarkup, /Loop: 0:08–0:18/);
  assert.match(activeMarkup, /aria-label="Stop and return to loop start"/);
  assert.match(activeMarkup, /aria-label="Clear loop"/);
  assert.match(activeMarkup, /data-loop-action-row="quick"/);
  assert.match(activeMarkup, /data-clear-loop-variant="icon-only"/);
  assert.doesNotMatch(activeMarkup, /<dt[^>]*>A<\/dt>/);
  assert.doesNotMatch(activeMarkup, /<dt[^>]*>B<\/dt>/);
  assert.doesNotMatch(activeMarkup, /<span>Clear loop<\/span>/);
  assert.match(
    activeMarkup,
    /<button[^>]*aria-label="Clear loop"[^>]*>[\s\S]*?data-loop-reset-icon/,
  );
  assert.ok(
    activeMarkup.indexOf("data-loop-reset-icon") >
      activeMarkup.indexOf('aria-label="Loop settings"'),
  );
  assert.doesNotMatch(activeMarkup, /Go to A/);

  const partialLoopMarkup = renderPlayer({ loopStart: 8, loopEnd: null });
  assert.match(partialLoopMarkup, /aria-expanded="true"/);
  assert.match(partialLoopMarkup, /aria-pressed="false"/);
  assert.match(partialLoopMarkup, /data-loop-markers-visible="true"/);

  const mappedMarkup = renderPlayer({
    loopStart: 8,
    loopEnd: 18,
    mapEntries,
  });
  assert.match(mappedMarkup, />Quick loop<\/button>/);
  assert.match(mappedMarkup, />By bars<\/button>/);
  assert.match(mappedMarkup, /aria-label="Quick loop"/);
  assert.match(mappedMarkup, /Loop: 0:08–0:18 \(approx\. bars 12–13\)/);
  assert.doesNotMatch(mappedMarkup, />From bar</);
  assert.doesNotMatch(mappedMarkup, />To bar</);

  const edgeMappedMarkup = renderPlayer({
    loopStart: 0,
    loopEnd: 14,
    mapEntries: edgeMapEntries,
  });
  assert.match(
    edgeMappedMarkup,
    /Loop: 0:00–0:14 \(approx\. bars 1–4\)/,
  );

  const repeatedMapEntries = [
    mapEntry({
      playIndex: 1,
      internalMeasure: 2,
      startSeconds: 2,
      endSeconds: 8,
    }),
    mapEntry({
      playIndex: 2,
      internalMeasure: 10,
      occurrence: 1,
      startSeconds: 10,
      endSeconds: 15,
    }),
    mapEntry({
      playIndex: 3,
      internalMeasure: 10,
      occurrence: 2,
      startSeconds: 20,
      endSeconds: 25,
    }),
  ];
  const repeatedBarMarkup = renderPlayer({
    loopStart: 2,
    loopEnd: 15,
    mapEntries: repeatedMapEntries,
  });
  assert.match(
    repeatedBarMarkup,
    /Loop: 0:02–0:15 \(approx\. bars 2–10\[1\]\)/,
  );

  const unmappedMarkup = renderPlayer({ loopStart: 8, loopEnd: 18 });
  assert.doesNotMatch(unmappedMarkup, />By bars<\/button>/);

  const fixedLoopMarkup = renderPlayer({
    allowCustomLoopEditing: false,
    loopStart: 8,
    loopEnd: 18,
  });
  assert.match(fixedLoopMarkup, /Loop: 0:08–0:18/);
  assert.doesNotMatch(fixedLoopMarkup, /aria-label="Clear loop"/);
} finally {
  await unlink(componentBundlePath).catch(() => undefined);
}

console.log("practice audio player checks passed");

async function importOutput(outputFiles, filename) {
  const output = outputFiles.find((file) =>
    file.path.replaceAll("\\", "/").endsWith(`/${filename}`),
  );
  assert.ok(output, `Missing bundled output: ${filename}`);

  return import(
    `data:text/javascript;base64,${Buffer.from(output.text).toString("base64")}`
  );
}

function assertControlOrder(markup) {
  const playIndex = markup.indexOf('data-control="play"');
  const stopIndex = markup.indexOf('data-control="stop"');
  const loopIndex = markup.indexOf('data-control="loop"');
  const tempoIndex = markup.indexOf('data-control="tempo"');

  assert.ok(playIndex >= 0);
  assert.ok(playIndex < stopIndex);
  assert.ok(stopIndex < loopIndex);
  assert.ok(loopIndex < tempoIndex);
}

function mapEntry({
  playIndex,
  internalMeasure,
  occurrence = 1,
  startSeconds,
  endSeconds,
}) {
  return {
    playIndex,
    internalMeasure,
    externalMeasure: String(internalMeasure),
    occurrence,
    startSeconds,
    endSeconds,
    durationSeconds:
      startSeconds === null || endSeconds === null
        ? null
        : endSeconds - startSeconds,
    needsReview: false,
  };
}

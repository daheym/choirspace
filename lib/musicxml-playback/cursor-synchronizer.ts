import type { OpenSheetMusicDisplay } from "opensheetmusicdisplay";
import type { MusicXmlPlaybackScore } from "@/lib/musicxml-playback/types";
import type { MusicXmlTransport } from "@/lib/musicxml-playback/transport";

type Iterator = OpenSheetMusicDisplay["cursor"]["iterator"];
type Entry = Readonly<{ offset: number; iterator: Iterator }>;

export type OsmdCursorMetrics = Readonly<{
  checkpointUpdates: number;
  entryCount: number;
  maximumUpdateMilliseconds: number;
  skippedSameCheckpointUpdates: number;
  totalUpdateMilliseconds: number;
}>;

/**
 * Bridges the authoritative Choirspace transport position to OSMD's native
 * cursor. Playback time belongs to the transport. A supplied score viewport
 * confines following to that element, leaving the surrounding page alone.
 */
export class OsmdCursorSynchronizer {
  private active: Entry | null = null;
  private checkpointUpdates = 0;
  private cursorVisible = false;
  private disposed = false;
  private followEnabled: boolean;
  private readonly scrollContainer: HTMLElement | undefined;
  private maximumUpdateMilliseconds = 0;
  private readonly measures = new Map<number, Entry[]>();
  private skippedSameCheckpointUpdates = 0;
  private totalUpdateMilliseconds = 0;
  readonly entryCount: number;

  constructor(
    private readonly osmd: OpenSheetMusicDisplay,
    private readonly score: MusicXmlPlaybackScore,
    options: Readonly<{
      followEnabled?: boolean;
      maxEntries?: number;
      scrollContainer?: HTMLElement;
    }> = {},
  ) {
    if (Number(osmd.Version.split(".")[0]) < 2) {
      throw new Error("osmd_cursor_requires_independent_iterator_clones");
    }
    if (!score.compatibility.playable) {
      throw new Error("unplayable_cursor_source");
    }

    this.followEnabled = options.followEnabled ?? true;
    this.scrollContainer = options.scrollContainer;
    // Native OSMD uses scrollIntoView(), which also moves every ancestor and
    // the document. Embedded players must scroll only their score viewport.
    this.osmd.FollowCursor = this.followEnabled && !this.scrollContainer;
    // Choirspace already expands repeats/endings. Index written order once and
    // use each playback occurrence only to select the written measure.
    osmd.EngravingRules.CursorIgnoreRepetitions = true;
    osmd.cursor.reset();
    const iterator = osmd.cursor.Iterator;
    const maxEntries = options.maxEntries ?? 20_000;
    let count = 0;
    while (!iterator.EndReached) {
      if (++count > maxEntries) throw new Error("osmd_cursor_index_limit");
      const measure = iterator.CurrentMeasureIndex;
      const entries = this.measures.get(measure) ?? [];
      entries.push({
        offset: iterator.CurrentRelativeInMeasureTimestamp.RealValue,
        iterator: iterator.clone(),
      });
      this.measures.set(measure, entries);
      iterator.moveToNextVisibleVoiceEntry(false);
    }
    this.entryCount = count;
    osmd.cursor.reset();
    osmd.cursor.hide();
  }

  /** Accepts transport score seconds, never wall-clock time or OSMD tempo. */
  update(position: number, force = false, show = true) {
    if (this.disposed) return false;
    if (!Number.isFinite(position)) throw new Error("invalid_cursor_position");
    const started = performance.now();
    const time = Math.max(0, Math.min(position, this.score.duration));
    const occurrenceIndex = floorIndex(
      this.score.measureOccurrences,
      time,
      (item) => item.startScoreTime,
    );
    const occurrence = this.score.measureOccurrences[occurrenceIndex];
    if (!occurrence) throw new Error("missing_cursor_occurrence");
    const tempo = this.score.tempoMap[
      floorIndex(this.score.tempoMap, time, (item) => item.scoreTime)
    ];
    if (!tempo) throw new Error("missing_cursor_tempo");
    const tick = tempo.tick +
      (time - tempo.scoreTime) * tempo.bpm * this.score.midiDivision / 60;
    // OSMD fractions are whole notes; MIDI division counts ticks per quarter.
    const offset = Math.max(0, tick - occurrence.startTick) /
      (4 * this.score.midiDivision);
    const entries = this.measures.get(occurrence.sourceMeasureIndex);
    if (!entries?.length) {
      throw new Error(`unmapped_cursor_measure:${occurrence.sourceMeasureIndex}`);
    }
    const entry = entries[floorIndex(entries, offset, (item) => item.offset)];
    if (entry === this.active && !force) {
      this.skippedSameCheckpointUpdates += 1;
      if (show && !this.cursorVisible) this.show();
      return false;
    }

    this.active = entry;
    // `iterator` is a typed public OSMD field. Checkpoints remain immutable;
    // native update() owns cursor drawing and page attachment.
    this.osmd.cursor.iterator = entry.iterator;
    if (show) {
      if (this.osmd.cursor.Hidden) this.osmd.cursor.show();
      // OSMD's first show draws the cursor; update also refreshes its page
      // attachment before the embedded viewport follows the checkpoint.
      this.osmd.cursor.update();
      this.scrollScoreToCursor();
      this.cursorVisible = true;
    }
    const elapsed = performance.now() - started;
    this.checkpointUpdates += 1;
    this.totalUpdateMilliseconds += elapsed;
    this.maximumUpdateMilliseconds = Math.max(
      this.maximumUpdateMilliseconds,
      elapsed,
    );
    return true;
  }

  setFollowEnabled(enabled: boolean) {
    if (this.disposed) return;
    this.followEnabled = enabled;
    this.osmd.FollowCursor = enabled && !this.scrollContainer;
    if (enabled && this.cursorVisible) {
      this.osmd.cursor.update();
      this.scrollScoreToCursor();
    }
  }

  setCursorVisible(visible: boolean) {
    if (this.disposed || visible === this.cursorVisible) return;
    if (visible) this.show();
    else this.hide();
  }

  getMetrics(): OsmdCursorMetrics {
    return {
      checkpointUpdates: this.checkpointUpdates,
      entryCount: this.entryCount,
      maximumUpdateMilliseconds: this.maximumUpdateMilliseconds,
      skippedSameCheckpointUpdates: this.skippedSameCheckpointUpdates,
      totalUpdateMilliseconds: this.totalUpdateMilliseconds,
    };
  }

  /**
   * The transport subscription handles seek, pause, tempo and loop changes
   * immediately. Bounded polling reads the audio-clock position while playing;
   * OSMD redraws only when the musical checkpoint changes.
   */
  connect(
    transport: Pick<MusicXmlTransport, "getSnapshot" | "subscribe">,
    intervalMs = 50,
  ) {
    let closed = false;
    let timer: ReturnType<typeof setInterval> | null = null;
    let playbackStarted = false;
    let unsubscribe = () => {};
    const close = () => {
      if (closed) return;
      closed = true;
      unsubscribe();
      if (timer !== null) clearInterval(timer);
      timer = null;
      this.hide();
    };
    const refresh = (force = false) => {
      if (closed || this.disposed) return;
      const snapshot = transport.getSnapshot();
      if (snapshot.status === "disposed") {
        close();
        return;
      }
      if (snapshot.status === "playing") playbackStarted = true;
      const shouldShow = playbackStarted &&
        (snapshot.status === "playing" || snapshot.status === "paused");
      if (shouldShow) this.update(snapshot.position, force, true);
      else this.setCursorVisible(false);

      if (snapshot.isPlaying && timer === null) {
        timer = setInterval(refresh, Math.max(25, intervalMs));
      } else if (!snapshot.isPlaying && timer !== null) {
        clearInterval(timer);
        timer = null;
      }
    };
    // Commands such as seek can stay inside the same held note. They still
    // need native follow scrolling; timer polling can skip that checkpoint.
    const subscribed = transport.subscribe(() => refresh(true));
    unsubscribe = subscribed;
    // A subscription implementation may synchronously publish a disposed
    // snapshot before returning its cleanup callback.
    if (closed) unsubscribe();
    refresh();
    return close;
  }

  dispose() {
    if (this.disposed) return;
    this.hide();
    this.osmd.FollowCursor = false;
    this.active = null;
    this.measures.clear();
    this.disposed = true;
  }

  private hide() {
    this.osmd.cursor.hide();
    this.cursorVisible = false;
  }

  private show() {
    if (!this.active) return;
    if (this.osmd.cursor.Hidden) this.osmd.cursor.show();
    this.osmd.cursor.update();
    this.scrollScoreToCursor();
    this.cursorVisible = true;
  }

  private scrollScoreToCursor() {
    const viewport = this.scrollContainer;
    const cursor = this.osmd.cursor.cursorElement;
    if (!this.followEnabled || !viewport || !viewport.contains(cursor)) return;
    const bounds = viewport.getBoundingClientRect();
    const note = cursor.getBoundingClientRect();
    if (!note.height || !viewport.clientHeight) return;
    // Relative geometry remains valid when the viewer is off-screen. Never
    // call scrollIntoView here: playback must not bring the page back to it.
    const top = note.top - bounds.top - viewport.clientTop;
    const left = note.left - bounds.left - viewport.clientLeft;
    viewport.scrollTo({
      top: viewport.scrollTop + top - Math.max(0, (viewport.clientHeight - note.height) / 2),
      left: left < 0 || left + note.width > viewport.clientWidth
        ? viewport.scrollLeft + left - Math.max(0, (viewport.clientWidth - note.width) / 2)
        : viewport.scrollLeft,
      behavior: "instant",
    });
  }
}

function floorIndex<T>(
  items: readonly T[],
  value: number,
  position: (item: T) => number,
) {
  let low = 0;
  let high = items.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (position(items[mid]) <= value + 1e-8) low = mid + 1;
    else high = mid;
  }
  return Math.max(0, low - 1);
}

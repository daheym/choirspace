import pianoSamples from "./upright-kw/manifest.json";

export type PlaybackSound = "warm" | "organ" | "piano";

// One bank per AudioContext. Both score players use identical, locally bundled
// sounds without fetching samples or introducing another audio output route.
export class PlaybackSoundBank {
  private organWave: PeriodicWave | null = null;
  private pianoBuffers = new Map<number, AudioBuffer>();

  constructor(private readonly context: AudioContext) {}

  createSource(sound: PlaybackSound, midiNote: number): OscillatorNode | AudioBufferSourceNode {
    if (sound === "piano") return this.createPianoSource(midiNote);
    const oscillator = this.context.createOscillator();
    oscillator.frequency.value = 440 * 2 ** ((midiNote - 69) / 12);
    if (sound === "organ") {
      this.organWave ??= this.context.createPeriodicWave(
        new Float32Array(5),
        new Float32Array([0, 1, 0.45, 0, 0.2]),
      );
      oscillator.setPeriodicWave(this.organWave);
    } else {
      oscillator.type = "triangle";
    }
    return oscillator;
  }

  private createPianoSource(midiNote: number) {
    const context = this.context;
    const zone = pianoSamples.samples.find(sample => midiNote <= sample.maxNote)
      ?? pianoSamples.samples[pianoSamples.samples.length - 1];
    let buffer = this.pianoBuffers.get(zone.rootNote);
    if (!buffer) {
      // The bank already balances levels. Decode only the requested root
      // synchronously so a live sound change never has to wait for I/O.
      const bytes = atob(zone.pcm16);
      buffer = context.createBuffer(1, bytes.length / 2, pianoSamples.sampleRate);
      const samples = buffer.getChannelData(0);
      for (let index = 0; index < samples.length; index++) {
        const unsigned = bytes.charCodeAt(index * 2) | (bytes.charCodeAt(index * 2 + 1) << 8);
        samples[index] = (unsigned >= 32768 ? unsigned - 65536 : unsigned) / 32768;
      }
      this.pianoBuffers.set(zone.rootNote, buffer);
    }
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.loopStart = zone.loopStart / pianoSamples.sampleRate;
    source.loopEnd = zone.loopEnd / pianoSamples.sampleRate;
    source.playbackRate.value = 2 ** ((midiNote - zone.rootNote + zone.pitchCorrection / 100) / 12);
    return source;
  }
}

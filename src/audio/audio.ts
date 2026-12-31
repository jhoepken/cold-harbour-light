import {
  earliestStart,
  transmissionEnd,
  type ToneSchedule,
  type ToneSegment,
} from '../cw/schedule';

const RAMP_S = 0.005;
const LEAD_IN_S = 0.08;
const SIDETONE_TC = 0.004;

export interface Playback {
  done: Promise<void>;
  cancel(): void;
  /** Audio-clock time (s) the first tone starts. */
  startS: number;
}

interface ActivePlayback {
  gain: GainNode;
  timer: number;
  resolve: () => void;
  t0: number;
  end: number;
  segments: ToneSegment[];
}

/**
 * Web Audio sidetone and CW playback. A single oscillator feeds two gain paths
 * (live sidetone and scheduled playback) that both pass through an analyser for the scope.
 */
export class AudioEngine {
  private ctx: AudioContext | undefined;
  private osc: OscillatorNode | undefined;
  private sidetone: GainNode | undefined;
  private bus: AnalyserNode | undefined;
  private playback: ActivePlayback | undefined;
  /** Audio-clock time the last transmission ended (finished or cut off). */
  private lastEnd: number | undefined;
  frequency = 650;
  volume = 0.7;
  /** Called whenever the browser starts, suspends or interrupts audio. */
  onStateChange: ((running: boolean) => void) | undefined;

  /** Must be called from a user gesture at least once. */
  init(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.ctx.addEventListener('statechange', () => this.onStateChange?.(this.running));
      this.bus = this.ctx.createAnalyser();
      this.bus.fftSize = 2048;
      this.bus.connect(this.ctx.destination);
      this.osc = this.ctx.createOscillator();
      this.osc.type = 'sine';
      this.osc.frequency.value = this.frequency;
      this.sidetone = this.ctx.createGain();
      this.sidetone.gain.value = 0;
      this.osc.connect(this.sidetone).connect(this.bus);
      this.osc.start();
    }
    this.ensureRunning();
    return this.ctx;
  }

  get running(): boolean {
    return this.ctx?.state === 'running';
  }

  /**
   * Resume audio the browser has paused. Besides 'suspended', Safari uses 'interrupted'
   * (e.g. when another tab or app takes the audio session); both need a resume().
   */
  ensureRunning(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state === 'running' || ctx.state === 'closed') return;
    ctx.resume().catch(() => {
      // Not allowed yet (no user gesture); retried on the next key press or click.
    });
  }

  get context(): AudioContext | undefined {
    return this.ctx;
  }

  /** CW signal analyser (sidetone + playback), for the oscilloscope. */
  get analyser(): AnalyserNode | undefined {
    return this.bus;
  }

  private meterBuf: Float32Array<ArrayBuffer> | undefined;

  /** Current peak of the CW signal, 0..1 (diagnostics). */
  signalPeak(): number {
    const a = this.bus;
    if (!a) return 0;
    if (!this.meterBuf || this.meterBuf.length !== a.fftSize) {
      this.meterBuf = new Float32Array(a.fftSize);
    }
    a.getFloatTimeDomainData(this.meterBuf);
    let peak = 0;
    for (const v of this.meterBuf) peak = Math.max(peak, Math.abs(v));
    return peak;
  }

  /**
   * Throw away the audio graph and create a fresh one on the next use. Fixes a context that
   * stays bound to an output device that went away (e.g. disconnected headphones).
   */
  reset(): void {
    this.stop();
    const ctx = this.ctx;
    this.ctx = undefined;
    this.osc = undefined;
    this.sidetone = undefined;
    this.bus = undefined;
    this.lastEnd = undefined;
    void ctx?.close().catch(() => {});
    this.onStateChange?.(false);
  }

  setFrequency(hz: number): void {
    this.frequency = hz;
    if (this.ctx && this.osc) this.osc.frequency.setValueAtTime(hz, this.ctx.currentTime);
  }

  setVolume(v: number): void {
    this.volume = v;
  }

  private get level(): number {
    return this.volume * 0.45;
  }

  toneOn(): void {
    const ctx = this.init();
    const g = this.sidetone!.gain;
    g.cancelScheduledValues(ctx.currentTime);
    g.setTargetAtTime(this.level, ctx.currentTime, SIDETONE_TC);
  }

  toneOff(): void {
    if (!this.ctx || !this.sidetone) return;
    const g = this.sidetone.gain;
    g.cancelScheduledValues(this.ctx.currentTime);
    g.setTargetAtTime(0, this.ctx.currentTime, SIDETONE_TC);
  }

  /**
   * Play a precomputed tone schedule, sample-accurately on the audio clock. It starts no
   * sooner than `minGapMs` after the previous transmission ended (a word gap between
   * stations calling).
   */
  play(schedule: ToneSchedule, minGapMs = 0): Playback {
    const ctx = this.init();
    this.stop();
    const gain = ctx.createGain();
    gain.gain.value = 0;
    this.osc!.connect(gain).connect(this.bus!);

    const t0 = earliestStart(ctx.currentTime, LEAD_IN_S, this.lastEnd, minGapMs / 1000);
    const level = this.level;
    for (const seg of schedule.segments) {
      const on = t0 + seg.on / 1000;
      const off = t0 + seg.off / 1000;
      const ramp = Math.min(RAMP_S, (off - on) / 3);
      gain.gain.setValueAtTime(0, on);
      gain.gain.linearRampToValueAtTime(level, on + ramp);
      gain.gain.setValueAtTime(level, off - ramp);
      gain.gain.linearRampToValueAtTime(0, off);
    }

    let resolve!: () => void;
    const done = new Promise<void>((r) => (resolve = r));
    const end = t0 + schedule.totalMs / 1000;
    const timer = window.setTimeout(() => this.finish(gain), (end - ctx.currentTime) * 1000 + 40);
    this.playback = { gain, timer, resolve, t0, end, segments: schedule.segments };
    return { done, cancel: () => this.finish(gain), startS: t0 };
  }

  get playing(): boolean {
    return this.playback !== undefined;
  }

  /** True while the scheduled playback tone is sounding (drives the mast lamp). */
  get playbackToneOn(): boolean {
    const p = this.playback;
    if (!p || !this.ctx) return false;
    const ms = (this.ctx.currentTime - p.t0) * 1000;
    return p.segments.some((s) => ms >= s.on && ms < s.off);
  }

  stop(): void {
    if (this.playback) this.finish(this.playback.gain);
  }

  private finish(gain: GainNode): void {
    const p = this.playback;
    if (!p || p.gain !== gain || !this.ctx) return;
    window.clearTimeout(p.timer);
    this.lastEnd = transmissionEnd(this.ctx.currentTime, p.t0, p.end, this.lastEnd);
    gain.gain.cancelScheduledValues(this.ctx.currentTime);
    gain.gain.setTargetAtTime(0, this.ctx.currentTime, SIDETONE_TC);
    const g = gain;
    window.setTimeout(() => g.disconnect(), 50);
    this.playback = undefined;
    p.resolve();
  }
}

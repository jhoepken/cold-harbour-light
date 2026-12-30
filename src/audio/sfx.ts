export type SfxType = 'hit' | 'miss' | 'damage';

interface SfxSpec {
  wave: OscillatorType;
  from: number;
  to: number;
  ramp: 'exp' | 'lin';
  gain: number;
  dur: number;
}

const SPECS: Record<SfxType, SfxSpec> = {
  hit: { wave: 'triangle', from: 520, to: 1100, ramp: 'exp', gain: 0.25, dur: 0.14 },
  miss: { wave: 'sawtooth', from: 170, to: 95, ramp: 'lin', gain: 0.2, dur: 0.2 },
  damage: { wave: 'square', from: 130, to: 42, ramp: 'exp', gain: 0.3, dur: 0.34 },
};

export function playSfx(ctx: AudioContext, type: SfxType, volume: number): void {
  const s = SPECS[type];
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = s.wave;
  osc.connect(g).connect(ctx.destination);
  osc.frequency.setValueAtTime(s.from, now);
  if (s.ramp === 'exp') osc.frequency.exponentialRampToValueAtTime(s.to, now + s.dur * 0.6);
  else osc.frequency.linearRampToValueAtTime(s.to, now + s.dur);
  g.gain.setValueAtTime(Math.max(0.0001, volume * s.gain), now);
  g.gain.exponentialRampToValueAtTime(0.001, now + s.dur);
  osc.start(now);
  osc.stop(now + s.dur + 0.01);
}

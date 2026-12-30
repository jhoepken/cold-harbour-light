import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/cw/drills';
import { PRESETS } from '../src/cw/licw';
import {
  assignTxWindows,
  extendRift,
  generateRift,
  PROGRESS_GOAL,
  progressFor,
  type RiftConfig,
} from '../src/game/riftGenerator';
import { callsignRange, tierProfile } from '../src/game/riftTiers';
import { TransmitQueue } from '../src/game/transmitQueue';
import { parisTimings } from '../src/cw/timing';
import { pickWeighted, weightsFromStats } from '../src/game/weakChars';

const base = (over: Partial<RiftConfig> = {}): RiftConfig => ({
  seed: 1234,
  stormTier: 1,
  enabledChars: ['R', 'E', 'A', 'T', 'I', 'N'],
  weakCharWeights: {},
  charWpm: 18,
  effWpm: 10,
  mode: 'MIXED',
  ...over,
});

const seeds = Array.from({ length: 40 }, (_, i) => (i * 7919 + 13) >>> 0);

describe('rift generator: determinism', () => {
  it('identical config produces identical timelines', () => {
    for (const seed of seeds) {
      expect(generateRift(base({ seed }))).toEqual(generateRift(base({ seed })));
    }
  });

  it('different seeds produce different timelines', () => {
    const a = JSON.stringify(generateRift(base({ seed: 1 })).events);
    const b = JSON.stringify(generateRift(base({ seed: 2 })).events);
    expect(a).not.toBe(b);
  });

  it('extensions are deterministic per (seed, chunk)', () => {
    expect(extendRift(base(), 0, 50)).toEqual(extendRift(base(), 0, 50));
    expect(extendRift(base(), 0, 50)).not.toEqual(extendRift(base(), 1, 50));
  });
});

describe('rift generator: progress integrity', () => {
  it('non-guardian progress reaches 100 % before the guardian, which comes last', () => {
    for (const seed of seeds) {
      for (const stormTier of [1, 6, 16, 30]) {
        const { events } = generateRift(base({ seed, stormTier }));
        const g = events.findIndex((e) => e.beat === 'guardian');
        expect(g).toBe(events.length - 1);
        const sum = events.slice(0, g).reduce((a, e) => a + e.target.progress, 0);
        expect(sum).toBeGreaterThanOrEqual(PROGRESS_GOAL);
      }
    }
  });

  it('events are in spawn order and use only enabled characters', () => {
    const cfg = base({ seed: 99, enabledChars: ['K', 'M', 'Y'] });
    const { events } = generateRift(cfg);
    for (let i = 1; i < events.length; i++) {
      expect(events[i]!.t).toBeGreaterThanOrEqual(events[i - 1]!.t);
    }
    for (const e of events) for (const t of e.target.tokens) expect(['K', 'M', 'Y']).toContain(t);
  });

  it('beats have the expected shape', () => {
    const all = seeds.flatMap((seed) => generateRift(base({ seed })).events);
    const beats = new Set(all.map((e) => e.beat));
    expect(beats).toEqual(new Set(['calm_stretch', 'fog_squall', 'relay_buoy', 'guardian']));
    for (const e of all) {
      if (e.beat === 'relay_buoy') {
        expect(e.target.kind).toBe('buoy');
        expect(e.target.buff).toBeDefined();
        expect(e.target.speedMul).toBe(0);
      } else if (e.beat === 'guardian') {
        expect(e.target.kind).toBe('guardian');
        expect(e.target.tokens).toHaveLength(tierProfile(1).guardianLen);
        expect(e.target.exchange).toBe(true); // MIXED: receive → send exchange
      } else {
        expect(e.target.progress).toBe(progressFor(e.target.tokens.length));
      }
    }
  });

  it('guardian mode follows the game mode', () => {
    const send = generateRift(base({ mode: 'SEND' })).events.at(-1)!.target;
    expect(send).toMatchObject({ mode: 'SEND' });
    expect(send.exchange).toBeUndefined();
    const rec = generateRift(base({ mode: 'RECEIVE' })).events.at(-1)!.target;
    expect(rec).toMatchObject({ mode: 'RECEIVE' });
    expect(rec.exchange).toBeUndefined();
  });
});

describe('rift generator: no receive audio overlap', () => {
  for (const mode of ['RECEIVE', 'MIXED'] as const) {
    it(`${mode}: transmission windows never collide`, () => {
      for (const seed of seeds) {
        for (const stormTier of [1, 10, 25]) {
          const { events } = generateRift(base({ seed, stormTier, mode }));
          const tx = events.filter((e) => e.target.mode === 'RECEIVE').map((e) => e.tx!);
          const wordGap = parisTimings(18, 10).wordGap / 1000;
          expect(tx.length).toBeGreaterThan(0);
          for (let i = 0; i < tx.length; i++) {
            expect(tx[i]!.end).toBeGreaterThan(tx[i]!.start);
            // at least a word gap between two stations calling
            if (i > 0) expect(tx[i]!.start - tx[i - 1]!.end).toBeGreaterThanOrEqual(wordGap - 1e-9);
          }
        }
      }
    });
  }

  it('a window never starts before its target spawns', () => {
    const { events } = generateRift(base({ mode: 'RECEIVE' }));
    for (const e of events) expect(e.tx!.start).toBeGreaterThanOrEqual(e.t);
  });

  it('SEND targets have no audio window', () => {
    const { events } = generateRift(base({ mode: 'SEND' }));
    expect(events.every((e) => e.tx === undefined)).toBe(true);
  });

  it('assignTxWindows can continue after a previous window', () => {
    const ev = extendRift(base({ mode: 'RECEIVE' }), 0, 10);
    assignTxWindows(ev, 18, 10, 30);
    expect(ev[0]!.tx!.start).toBeGreaterThanOrEqual(30 + parisTimings(18, 10).wordGap / 1000);
  });
});

describe('storm tier scaling', () => {
  it('higher tiers are strictly faster and never easier', () => {
    for (let t = 1; t < 40; t++) {
      const a = tierProfile(t);
      const b = tierProfile(t + 1);
      expect(b.speedMul).toBeGreaterThan(a.speedMul);
      expect(b.squallMax).toBeGreaterThanOrEqual(a.squallMax);
      expect(b.callsignMin).toBeGreaterThanOrEqual(a.callsignMin);
      expect(b.callsignMax).toBeGreaterThanOrEqual(a.callsignMax);
      expect(b.squallMaxLen).toBeGreaterThanOrEqual(a.squallMaxLen);
      expect(b.guardianLen).toBeGreaterThanOrEqual(a.guardianLen);
      expect(b.gapScale).toBeLessThanOrEqual(a.gapScale);
      expect(b.timeScale).toBeLessThanOrEqual(a.timeScale);
    }
  });

  it('caps live vessels at 2 for tiers 1–2 and 3 above', () => {
    expect([1, 2, 3, 10, 50].map((t) => tierProfile(t).maxLive)).toEqual([2, 2, 3, 3, 3]);
    for (let t = 1; t < 60; t++) {
      expect(tierProfile(t + 1).maxLive).toBeGreaterThanOrEqual(tierProfile(t).maxLive);
    }
  });

  it('tier bands expand complexity', () => {
    expect(tierProfile(1)).toMatchObject({ squallMax: 3, guardianLen: 4 });
    expect(tierProfile(16)).toMatchObject({ squallMax: 5 });
    expect(tierProfile(0)).toEqual(tierProfile(1));
  });

  it('higher tiers pack beats tighter and use longer callsigns', () => {
    const span = (tier: number) =>
      seeds.reduce((a, seed) => {
        const ev = generateRift(base({ seed, stormTier: tier })).events;
        return a + ev.length / ev.at(-2)!.t;
      }, 0);
    expect(span(20)).toBeGreaterThan(span(1));
    const g = (tier: number) => generateRift(base({ stormTier: tier })).events.at(-1)!.target;
    expect(g(20).tokens.length).toBeGreaterThan(g(1).tokens.length);
  });
});

describe('callsign length by tier', () => {
  it('starts with single characters and reaches about three by tier 5', () => {
    expect(callsignRange(1)).toEqual([1, 1]);
    expect(callsignRange(2)).toEqual([1, 2]);
    expect(callsignRange(3)).toEqual([2, 2]);
    expect(callsignRange(4)).toEqual([2, 3]);
    expect(callsignRange(5)).toEqual([3, 3]);
    expect(callsignRange(10)).toEqual([3, 4]);
    expect(callsignRange(15)).toEqual([3, 5]);
    expect(callsignRange(99)).toEqual([3, 5]);
  });

  it('generated vessels follow the tier range (squalls one shorter)', () => {
    for (const tier of [1, 2, 3, 4, 5, 12]) {
      const p = tierProfile(tier);
      for (const seed of seeds) {
        for (const e of generateRift(base({ seed, stormTier: tier })).events) {
          const n = e.target.tokens.length;
          if (e.beat === 'calm_stretch') {
            expect(n).toBeGreaterThanOrEqual(p.callsignMin);
            expect(n).toBeLessThanOrEqual(p.callsignMax);
          } else if (e.beat === 'fog_squall') {
            expect(n).toBeGreaterThanOrEqual(p.squallMinLen);
            expect(n).toBeLessThanOrEqual(p.squallMaxLen);
          }
        }
      }
    }
  });

  it('tier 1 is all single characters except the guardian', () => {
    const ev = generateRift(base({ stormTier: 1 })).events;
    expect(ev.filter((e) => e.beat !== 'guardian').every((e) => e.target.tokens.length === 1)).toBe(
      true,
    );
  });
});

describe('weak-point biasing', () => {
  it('weights follow error rates', () => {
    const w = weightsFromStats({ A: { hits: 20, misses: 0 }, R: { hits: 5, misses: 15 } });
    expect(w.A).toBe(1);
    expect(w.R).toBeGreaterThan(3);
    expect(w.R).toBeLessThanOrEqual(4);
  });

  it('weak characters are picked more often', () => {
    const rng = mulberry32(5);
    const counts = { A: 0, R: 0 };
    for (let i = 0; i < 4000; i++) counts[pickWeighted(['A', 'R'] as const, { R: 3 }, rng)]++;
    expect(counts.R / counts.A).toBeGreaterThan(2.5);
    expect(counts.R / counts.A).toBeLessThan(3.5);
  });

  it('the generator biases toward weak characters', () => {
    const count = (weights: Record<string, number>) =>
      seeds
        .flatMap((seed) => generateRift(base({ seed, weakCharWeights: weights })).events)
        .flatMap((e) => e.target.tokens)
        .filter((t) => t === 'N').length;
    expect(count({ N: 4 })).toBeGreaterThan(count({}) * 1.8);
  });

  it('pickWeighted handles zero weights and empty lists', () => {
    expect(pickWeighted(['A', 'B'], { A: 0, B: 0 }, mulberry32(1))).toMatch(/[AB]/);
    expect(() => pickWeighted([], {}, mulberry32(1))).toThrow();
  });
});

describe('TransmitQueue', () => {
  it('holds one transmitter at a time and hands off FIFO', () => {
    const q = new TransmitQueue();
    q.add(1);
    q.add(2);
    q.add(3);
    q.add(2);
    expect(q.current).toBe(1);
    expect(q.size).toBe(3);
    q.remove(3);
    expect(q.current).toBe(1);
    q.remove(1);
    expect(q.current).toBe(2);
    q.remove(2);
    expect(q.current).toBeUndefined();
  });

  it('hands off to the highest priority (closest) waiting target', () => {
    const q = new TransmitQueue();
    [1, 2, 3].forEach((i) => q.add(i));
    q.remove(1, (id) => ({ 2: 0.2, 3: 0.7 })[id] ?? 0);
    expect(q.current).toBe(3);
    expect(q.has(2)).toBe(true);
    q.clear();
    expect(q.size).toBe(0);
  });

  it('never pre-empts the current transmitter', () => {
    const q = new TransmitQueue();
    q.add(5);
    q.add(6);
    q.remove(6);
    expect(q.current).toBe(5);
  });
});

describe('presets used by tiers exist', () => {
  it('BC1 is available for tier configs', () => {
    expect(generateRift(base({ enabledChars: PRESETS.BC1.chars })).events.length).toBeGreaterThan(
      3,
    );
  });
});

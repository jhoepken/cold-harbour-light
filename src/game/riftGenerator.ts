import { mulberry32, pick, wordsForPool, type Rng, type TargetKind } from '../cw/drills';
import { MORSE_MAP, type Token } from '../cw/morse';
import { tokensToToneSchedule } from '../cw/schedule';
import { parisTimings } from '../cw/timing';
import type { BuffId, EnemyKind, EnemyMode } from './enemy';
import { tierProfile, type TierProfile } from './riftTiers';
import type { GameMode } from './session';
import { pickWeighted } from './weakChars';
import { BIOMES, type Weather } from './weather';

export interface RiftConfig {
  seed: number;
  stormTier: number;
  /** e.g. an LICW BC1/BC2 subset. */
  enabledChars: readonly Token[];
  /** Weak-point bias, from the persisted accuracy history. */
  weakCharWeights: Readonly<Record<Token, number>>;
  charWpm: number;
  effWpm: number;
  mode: GameMode;
  targetKind?: TargetKind;
  minChars?: number;
  maxChars?: number;
}

export type BeatType = 'calm_stretch' | 'fog_squall' | 'relay_buoy' | 'guardian';

export interface TargetSpec {
  text: string;
  tokens: Token[];
  mode: EnemyMode;
  kind: EnemyKind;
  /** Shift progress (percent points) when cleared. */
  progress: number;
  /** Multiplier on the normal approach speed (0 = stationary). */
  speedMul: number;
  laneX: number;
  variant: 0 | 1 | 2;
  buff?: BuffId;
  /** Guardian receive→send exchange. */
  exchange?: boolean;
}

/** Planned receive-audio window in seconds from the start of the shift. */
export interface TxWindow {
  start: number;
  end: number;
}

export interface EncounterEvent {
  /** Spawn time in seconds from the start of the shift. */
  t: number;
  beat: BeatType;
  target: TargetSpec;
  /** Receive targets only. */
  tx?: TxWindow;
}

export interface RiftPlan {
  seed: number;
  tier: number;
  biome: Weather;
  /** Shift timer in seconds. */
  timeLimit: number;
  /** Beats in spawn order; the guardian is always last. */
  events: EncounterEvent[];
}

export const PROGRESS_GOAL = 100;
export const BUOY_PROGRESS = 2;
/** Pause between two receive transmissions. */
export const TX_GAP = 0.6;
const BUFFS: readonly BuffId[] = ['turbo', 'calm', 'repair'];

/** Progress for clearing a target of `len` characters. */
export function progressFor(len: number): number {
  return 4 + 2 * len;
}

interface Ctx {
  cfg: RiftConfig;
  profile: TierProfile;
  rng: Rng;
  pool: Token[];
}

function makeCtx(cfg: RiftConfig, rng: Rng): Ctx {
  const pool = cfg.enabledChars.length > 0 ? [...cfg.enabledChars] : ['E'];
  return { cfg, profile: tierProfile(cfg.stormTier), rng, pool };
}

function randomLen(ctx: Ctx, min: number, max: number): number {
  const lo = Math.max(1, Math.min(min, max));
  const hi = Math.max(lo, max);
  return lo + Math.floor(ctx.rng() * (hi - lo + 1));
}

function callsign(ctx: Ctx, len: number, shortCodes = false): Token[] {
  const { cfg, rng } = ctx;
  if (cfg.targetKind === 'WORD' && !shortCodes) {
    const words = wordsForPool(ctx.pool).filter((w) => w.length === len);
    if (words.length > 0) return [...pick(words, rng)];
  }
  let src = ctx.pool.filter((c) => c.length === 1);
  if (src.length === 0) src = ctx.pool;
  if (shortCodes) {
    const short = src.filter((c) => (MORSE_MAP[c]?.length ?? 9) <= 3);
    if (short.length > 0) src = short;
  }
  return Array.from({ length: len }, () => pickWeighted(src, cfg.weakCharWeights, rng));
}

function targetMode(ctx: Ctx): EnemyMode {
  const m = ctx.cfg.mode;
  if (m === 'MIXED') return ctx.rng() < 0.5 ? 'SEND' : 'RECEIVE';
  return m;
}

function spec(ctx: Ctx, tokens: Token[], overrides: Partial<TargetSpec> = {}): TargetSpec {
  const { rng } = ctx;
  return {
    text: tokens.join(''),
    tokens,
    mode: targetMode(ctx),
    kind: 'vessel',
    progress: progressFor(tokens.length),
    speedMul: 1,
    laneX: rng() * 1.3 - 0.65,
    variant: Math.floor(rng() * 3) as 0 | 1 | 2,
    ...overrides,
  };
}

/**
 * Generate beats from `startT` until at least `goal` progress is available.
 * Returns the events and the time after the last beat.
 */
function generateBeats(ctx: Ctx, startT: number, goal: number, allowBuoyFirst: boolean) {
  const { rng, profile, cfg } = ctx;
  const minLen = cfg.minChars ?? 1;
  const maxLen = Math.min(10, (cfg.maxChars ?? minLen) + profile.extraLen);
  const events: EncounterEvent[] = [];
  let t = startT;
  let progress = 0;
  let prev: BeatType | undefined = allowBuoyFirst ? undefined : 'relay_buoy';

  while (progress < goal) {
    const roll = rng();
    let beat: BeatType = roll < 0.45 ? 'calm_stretch' : roll < 0.82 ? 'fog_squall' : 'relay_buoy';
    if (beat === 'relay_buoy' && prev === 'relay_buoy') beat = 'calm_stretch';

    if (beat === 'calm_stretch') {
      const s = spec(ctx, callsign(ctx, randomLen(ctx, minLen, maxLen)), { speedMul: 0.8 });
      events.push({ t, beat, target: s });
      progress += s.progress;
      t += 5.5 * profile.gapScale;
    } else if (beat === 'fog_squall') {
      const n = 2 + Math.floor(rng() * (profile.squallMax - 1));
      const shortMax = Math.max(1, Math.min(2, maxLen));
      for (let i = 0; i < n; i++) {
        const s = spec(ctx, callsign(ctx, randomLen(ctx, 1, shortMax), true), { speedMul: 1.15 });
        events.push({ t, beat, target: s });
        progress += s.progress;
        t += 1.2 * profile.gapScale;
      }
      t += 4.5 * profile.gapScale;
    } else {
      const s = spec(ctx, callsign(ctx, 1, true), {
        kind: 'buoy',
        progress: BUOY_PROGRESS,
        speedMul: 0,
        buff: pick(BUFFS, rng),
      });
      events.push({ t, beat, target: s });
      progress += s.progress;
      t += 2.5 * profile.gapScale;
    }
    prev = beat;
  }
  return { events, endT: t, progress };
}

/** Assign non-overlapping receive windows in spawn order, starting after `afterT`. */
export function assignTxWindows(
  events: EncounterEvent[],
  charWpm: number,
  effWpm: number,
  afterT = -Infinity,
): number {
  const timings = parisTimings(charWpm, effWpm);
  let lastEnd = afterT;
  for (const ev of events) {
    if (ev.target.mode !== 'RECEIVE') continue;
    const dur = tokensToToneSchedule(ev.target.tokens, timings).totalMs / 1000;
    const start = Math.max(ev.t, lastEnd + TX_GAP);
    ev.tx = { start, end: start + dur };
    lastEnd = ev.tx.end;
  }
  return lastEnd;
}

function guardianEvent(ctx: Ctx, t: number): EncounterEvent {
  const tokens = callsign(ctx, ctx.profile.guardianLen);
  const m = ctx.cfg.mode;
  return {
    t,
    beat: 'guardian',
    target: spec(ctx, tokens, {
      kind: 'guardian',
      progress: 0,
      speedMul: 0.45,
      laneX: (ctx.rng() - 0.5) * 0.4,
      variant: 0,
      mode: m === 'SEND' ? 'SEND' : 'RECEIVE',
      exchange: m === 'MIXED' ? true : undefined,
    }),
  };
}

/** Deterministic Storm Shift timeline for a seed and tier. */
export function generateRift(cfg: RiftConfig): RiftPlan {
  const rng = mulberry32(cfg.seed);
  const ctx = makeCtx(cfg, rng);
  const biome = pick(BIOMES, rng);
  const { events, endT } = generateBeats(ctx, 2, PROGRESS_GOAL, false);
  const guardian = guardianEvent(ctx, endT + 3);
  const all = [...events, guardian];
  assignTxWindows(all, cfg.charWpm, cfg.effWpm);
  const timeLimit = Math.round((endT + 60 + ctx.profile.guardianLen * 6) * ctx.profile.timeScale);
  return { seed: cfg.seed, tier: ctx.profile.tier, biome, timeLimit, events: all };
}

/**
 * More beats for when the planned timeline ran out before reaching 100 % (vessels were lost).
 * Deterministic for (seed, chunk).
 */
export function extendRift(cfg: RiftConfig, chunk: number, startT: number): EncounterEvent[] {
  const rng = mulberry32((cfg.seed ^ Math.imul(chunk + 1, 0x9e3779b1)) >>> 0);
  const ctx = makeCtx(cfg, rng);
  return generateBeats(ctx, startT, 30, true).events;
}

/** A fresh random 32-bit seed. */
export function randomSeed(rng: Rng = Math.random): number {
  return Math.floor(rng() * 0x100000000) >>> 0;
}

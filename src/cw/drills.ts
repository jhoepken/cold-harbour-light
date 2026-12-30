import { COMMON_WORDS } from './licw';
import type { Token } from './morse';

export type Rng = () => number;
export type TargetKind = 'RANDOM' | 'WORD';

export interface Target {
  text: string;
  tokens: Token[];
}

/** Seedable PRNG (mulberry32). */
export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function pick<T>(items: readonly T[], rng: Rng): T {
  const item = items[Math.floor(rng() * items.length)];
  if (item === undefined) throw new Error('pick from empty list');
  return item;
}

function randomGroup(pool: readonly Token[], len: number, rng: Rng): Target {
  const singles = pool.filter((c) => c.length === 1);
  const src = singles.length > 0 ? singles : pool;
  const tokens = Array.from({ length: len }, () => pick(src, rng));
  return { text: tokens.join(''), tokens };
}

export function wordsForPool(
  pool: readonly Token[],
  words: readonly string[] = COMMON_WORDS,
): string[] {
  const set = new Set(pool);
  return words.filter((w) => [...w].every((ch) => set.has(ch)));
}

export interface LengthRange {
  min: number;
  max: number;
}

export const MIN_TARGET_LEN = 1;
export const MAX_TARGET_LEN = 10;

/** Clamp to [1, 10] and make sure min <= max. */
export function normalizeRange(r: LengthRange): LengthRange {
  const clamp = (v: number) =>
    Math.min(MAX_TARGET_LEN, Math.max(MIN_TARGET_LEN, Math.round(v) || MIN_TARGET_LEN));
  const min = clamp(r.min);
  return { min, max: Math.max(min, clamp(r.max)) };
}

function randomLength({ min, max }: LengthRange, rng: Rng): number {
  return min + Math.floor(rng() * (max - min + 1));
}

/**
 * RANDOM: a random group of min..max tokens (a single token may be a prosign).
 * WORD: a common word with min..max letters using only pool characters;
 * falls back to a random group if no word fits.
 */
export function generateTarget(
  pool: readonly Token[],
  kind: TargetKind,
  rng: Rng,
  range: LengthRange = { min: 1, max: 1 },
): Target {
  if (pool.length === 0) return { text: 'E', tokens: ['E'] };
  const r = normalizeRange(range);

  if (kind === 'WORD') {
    const valid = wordsForPool(pool).filter((w) => w.length >= r.min && w.length <= r.max);
    if (valid.length > 0) {
      const word = pick(valid, rng);
      return { text: word, tokens: [...word] };
    }
  }
  const len = randomLength(r, rng);
  if (len === 1) {
    const ch = pick(pool, rng);
    return { text: ch, tokens: [ch] };
  }
  return randomGroup(pool, len, rng);
}

import type { Rng } from '../cw/drills';
import type { Token } from '../cw/morse';
import type { CharStat } from './session';

/** Largest weight a single weak character can get (1 = normal). */
export const MAX_WEAK_WEIGHT = 4;

/**
 * Per-character weights from accumulated accuracy history: characters you miss more often
 * are picked more often. Unseen or error-free characters weigh 1.
 */
export function weightsFromStats(stats: Record<Token, CharStat>): Record<Token, number> {
  const out: Record<Token, number> = {};
  for (const [token, s] of Object.entries(stats)) {
    // Smoothed error rate: a single miss on a new character doesn't dominate.
    const rate = s.misses / (s.hits + s.misses + 3);
    out[token] = Math.min(MAX_WEAK_WEIGHT, 1 + 4 * rate);
  }
  return out;
}

/** Weighted random pick; missing weights count as 1. */
export function pickWeighted<T extends string>(
  items: readonly T[],
  weights: Readonly<Record<string, number>>,
  rng: Rng,
): T {
  if (items.length === 0) throw new Error('pick from empty list');
  const w = items.map((i) => Math.max(0, weights[i] ?? 1));
  const total = w.reduce((a, b) => a + b, 0);
  if (total <= 0) return items[Math.floor(rng() * items.length)]!;
  let x = rng() * total;
  for (let i = 0; i < items.length; i++) {
    x -= w[i]!;
    if (x < 0) return items[i]!;
  }
  return items[items.length - 1]!;
}

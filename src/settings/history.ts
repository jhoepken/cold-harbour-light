import type { Token } from '../cw/morse';
import type { CharStat } from '../game/session';
import type { KeyValueStore } from './settings';

export const HISTORY_KEY = 'cold-harbour:char-history:v1';
/** Cap per character so old results fade as new ones arrive. */
export const HISTORY_CAP = 60;

export type CharHistory = Record<Token, CharStat>;

/** Add a run's per-character results; counts are scaled down once a character exceeds the cap. */
export function mergeHistory(history: CharHistory, run: Record<Token, CharStat>): CharHistory {
  const out: CharHistory = { ...history };
  for (const [token, s] of Object.entries(run)) {
    const prev = out[token] ?? { hits: 0, misses: 0 };
    let hits = prev.hits + s.hits;
    let misses = prev.misses + s.misses;
    const total = hits + misses;
    if (total > HISTORY_CAP) {
      const k = HISTORY_CAP / total;
      hits = Math.round(hits * k);
      misses = Math.round(misses * k);
    }
    out[token] = { hits, misses };
  }
  return out;
}

const isStat = (v: unknown): v is CharStat =>
  !!v &&
  typeof v === 'object' &&
  Number.isFinite((v as CharStat).hits) &&
  Number.isFinite((v as CharStat).misses);

export function loadHistory(store: KeyValueStore | undefined): CharHistory {
  try {
    const raw: unknown = JSON.parse(store?.getItem(HISTORY_KEY) ?? '{}');
    if (!raw || typeof raw !== 'object') return {};
    return Object.fromEntries(Object.entries(raw).filter(([, v]) => isStat(v))) as CharHistory;
  } catch {
    return {};
  }
}

export function saveHistory(store: KeyValueStore | undefined, history: CharHistory): void {
  try {
    store?.setItem(HISTORY_KEY, JSON.stringify(history));
  } catch {
    // storage unavailable; history stays in memory
  }
}

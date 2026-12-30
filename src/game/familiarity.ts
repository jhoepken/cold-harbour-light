import { LICW_GROUPS, type LicwGroup } from '../cw/licw';
import type { Token } from '../cw/morse';

/**
 * Familiarity lesson, after the LICW Morse Practice Page "Familiarity" preset: each new letter
 * is first spoken, then sent in CW twice, in the LICW card order (rotations of the group).
 */
export const FAMILIARITY_CW_REPEATS = 2;
/** Pause after a card before the next one (LICW "thinking time"). */
export const FAMILIARITY_THINK_S = 1.5;
/** Pause between the spoken name and the first CW. */
export const FAMILIARITY_AFTER_VOICE_S = 0.25;

/**
 * LICW card order: the group, then each rotation, then the group again.
 * R E A → R E A  E A R  A R E  R E A (12 cards, as in BC1_FAM_REA).
 */
export function familiarityOrder(letters: readonly Token[]): Token[] {
  const n = letters.length;
  if (n === 0) return [];
  const cards: Token[] = [];
  for (let r = 0; r < n; r++) for (let i = 0; i < n; i++) cards.push(letters[(i + r) % n]!);
  cards.push(...letters);
  return cards;
}

const SPOKEN: Record<string, string> = {
  '.': 'period',
  '/': 'slash',
  '=': 'equals',
  '?': 'question mark',
  AR: 'A R',
  SK: 'S K',
};

/** How the voice names a token (letters and digits as themselves). */
export function spokenName(token: Token): string {
  return SPOKEN[token] ?? token;
}

/**
 * The newest LICW group in the pool: the last group (in course order) that is fully active.
 * Falls back to the last three active characters for custom pools.
 */
export function newestGroup(pool: readonly Token[]): { label: string; letters: Token[] } {
  const set = new Set(pool);
  let found: LicwGroup | undefined;
  for (const g of LICW_GROUPS) if (g.chars.every((c) => set.has(c))) found = g;
  if (found) return { label: found.label, letters: [...found.chars] };
  return { label: 'Your letters', letters: pool.slice(-3) };
}

import type { Rng } from '../cw/drills';
import type { Token } from '../cw/morse';
import { statRows, type Skill, type StatsStore } from '../stats/charStats';

/** Weak-letter practice: a calm drill on your weakest letters, mixed with some others. */
export const FOCUS_PROMPTS = 25;
export const FOCUS_GROUP_LEN = 3;
/** Share of letters taken from your other (not weak) active letters. */
export const OTHER_SHARE = 1 / 3;
export const MAX_WEAK = 5;
/** Letters below this accuracy (with enough attempts) count as weak. */
export const WEAK_BELOW = 0.9;
export const MIN_ATTEMPTS = 3;

/** The weakest active letters for a skill, worst first (at most MAX_WEAK). */
export function weakLetters(
  stats: StatsStore,
  skill: Skill,
  active: readonly Token[],
  max = MAX_WEAK,
): Token[] {
  const set = new Set(active);
  return statRows(stats, skill, 'worst')
    .filter(
      (r) =>
        set.has(r.token) &&
        r.attempts >= MIN_ATTEMPTS &&
        r.accuracy !== undefined &&
        r.accuracy < WEAK_BELOW,
    )
    .slice(0, max)
    .map((r) => r.token);
}

function shuffle<T>(items: T[], rng: Rng): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [items[i], items[j]] = [items[j]!, items[i]!];
  }
  return items;
}

/** `n` letters spread evenly over `pool` (±1), in random order. */
function balanced(pool: readonly Token[], n: number, rng: Rng): Token[] {
  const bag: Token[] = [];
  while (bag.length < n) bag.push(...shuffle([...pool], rng));
  return bag.slice(0, n);
}

/**
 * `prompts` groups of `groupLen` letters: about two thirds weak letters, one third from the
 * other active letters (all weak if there are no others). Each group contains a weak letter.
 */
export function makeFocusDrill(
  weak: readonly Token[],
  others: readonly Token[],
  rng: Rng,
  prompts = FOCUS_PROMPTS,
  groupLen = FOCUS_GROUP_LEN,
): Token[][] {
  if (weak.length === 0) return [];
  const total = prompts * groupLen;
  const otherCount = others.length > 0 ? Math.round(total * OTHER_SHARE) : 0;
  // One weak letter per group is guaranteed; the remaining slots are shuffled.
  const anchors = balanced(weak, prompts, rng);
  const rest = shuffle(
    [...balanced(weak, total - prompts - otherCount, rng), ...balanced(others, otherCount, rng)],
    rng,
  );
  return anchors.map((anchor, i) =>
    shuffle([anchor, ...rest.slice(i * (groupLen - 1), (i + 1) * (groupLen - 1))], rng),
  );
}

/** Accuracy (0..1) on `letters` for a skill, or undefined without attempts. */
export function accuracyOn(
  stats: StatsStore,
  skill: Skill,
  letters: readonly Token[],
): number | undefined {
  let hits = 0;
  let attempts = 0;
  for (const r of statRows(stats, skill, 'course', letters)) {
    if (!letters.includes(r.token)) continue;
    hits += r.hits;
    attempts += r.attempts;
  }
  return attempts > 0 ? hits / attempts : undefined;
}

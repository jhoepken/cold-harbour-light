import type { Rng } from '../cw/drills';
import { nextTriplet } from '../cw/licw';
import { REPLAY_CREDIT } from './session';
import type { Token } from '../cw/morse';
import type { CharStat } from './session';

/**
 * Readiness check: a single randomized receive drill on the current letter pool that decides
 * whether the next LICW triplet can be added.
 */
export const DRILL_PROMPTS = 40;
export const DRILL_GROUP_LEN = 3;
/** Pass when overall accuracy and every single letter reach these thresholds. */
export const PASS_OVERALL = 0.9;
export const PASS_PER_LETTER = 0.8;

function shuffle<T>(items: T[], rng: Rng): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [items[i], items[j]] = [items[j]!, items[i]!];
  }
  return items;
}

/**
 * `prompts` groups of `groupLen` letters. Letters are balanced: every pool letter appears
 * equally often (±1) across the whole drill, in random order.
 */
export function makeDrill(
  pool: readonly Token[],
  rng: Rng,
  prompts = DRILL_PROMPTS,
  groupLen = DRILL_GROUP_LEN,
): Token[][] {
  const letters = pool.length > 0 ? [...pool] : ['E'];
  const total = prompts * groupLen;
  const bag: Token[] = [];
  while (bag.length < total) bag.push(...shuffle([...letters], rng));
  const picked = shuffle(bag.slice(0, total), rng);
  return Array.from({ length: prompts }, (_, i) => picked.slice(i * groupLen, (i + 1) * groupLen));
}

export interface DrillResult {
  pass: boolean;
  /** Overall accuracy 0..1. */
  overall: number;
  /** Letters below the per-letter threshold, worst first. */
  weak: Token[];
  correct: number;
  total: number;
}

export function evaluateDrill(stats: Readonly<Record<Token, CharStat>>): DrillResult {
  let correct = 0;
  let total = 0;
  const weak: { token: Token; rate: number }[] = [];
  for (const [token, s] of Object.entries(stats)) {
    const n = s.hits + s.misses;
    if (n === 0) continue;
    correct += s.hits;
    total += n;
    const rate = s.hits / n;
    if (rate < PASS_PER_LETTER) weak.push({ token, rate });
  }
  const overall = total === 0 ? 0 : correct / total;
  weak.sort((a, b) => a.rate - b.rate || a.token.localeCompare(b.token));
  return {
    pass: total > 0 && overall >= PASS_OVERALL && weak.length === 0,
    overall,
    weak: weak.map((w) => w.token),
    correct,
    total,
  };
}

export interface DrillAnswer {
  correct: boolean;
  /** 1, or half when the group was replayed before this letter (0 when wrong). */
  credit: number;
  expected: Token;
  /** The current group is complete. */
  groupDone: boolean;
  /** The whole drill is complete. */
  done: boolean;
}

/** Runs a drill: one group at a time, each typed letter is scored and final. */
export class ReadinessDrill {
  readonly groups: Token[][];
  readonly stats: Record<Token, CharStat> = {};
  /** Answers for the current group (true = correct). */
  marks: boolean[] = [];
  /** Replays in this drill (Tab). */
  replays = 0;
  private index = 0;
  /** Position in the current group from which letters get half credit. */
  private replayFrom: number | undefined;

  /** Pass `groups` to drill a prepared set (e.g. weak-letter practice) instead of the pool. */
  constructor(pool: readonly Token[], rng: Rng, prompts = DRILL_PROMPTS, groups?: Token[][]) {
    this.groups = groups ?? makeDrill(pool, rng, prompts);
  }

  /** 0-based index of the current group (= groups answered so far). */
  get position(): number {
    return this.index;
  }

  get done(): boolean {
    return this.index >= this.groups.length;
  }

  get current(): Token[] | undefined {
    return this.groups[this.index];
  }

  expected(): Token | undefined {
    return this.current?.[this.marks.length];
  }

  /** Replaying the current group: letters copied from now on get half credit. */
  replay(): void {
    if (this.done) return;
    this.replays++;
    this.replayFrom ??= this.marks.length;
  }

  answer(token: Token | undefined): DrillAnswer | undefined {
    const expected = this.expected();
    if (expected === undefined) return undefined;
    const correct = token === expected;
    const half = this.replayFrom !== undefined && this.marks.length >= this.replayFrom;
    const credit = correct ? (half ? REPLAY_CREDIT : 1) : 0;
    const s = (this.stats[expected] ??= { hits: 0, misses: 0 });
    s.hits += credit;
    s.misses += 1 - credit;
    this.marks.push(correct);
    const groupDone = this.marks.length >= (this.current?.length ?? 0);
    if (groupDone) {
      this.index++;
      this.marks = [];
      this.replayFrom = undefined;
    }
    return { correct, credit, expected, groupDone, done: this.done };
  }

  result(): DrillResult {
    return evaluateDrill(this.stats);
  }
}

/** The parts of the settings a passed check changes. */
export interface PoolProgress {
  activeChars: Token[];
  riftTier: number;
  riftBest: number;
}

export interface PassOutcome {
  next: PoolProgress;
  added: Token[];
  /** LICW group label, e.g. "BC1 G3". */
  label: string;
}

/**
 * After a passed check: add the next LICW triplet to the pool (old + new letters) and restart
 * Storm Shift at tier 1 for the new letter set (selected and best tier).
 * Returns undefined when every LICW group is already active.
 */
export function applyPass(p: PoolProgress): PassOutcome | undefined {
  const next = nextTriplet(p.activeChars);
  if (!next) return undefined;
  return {
    next: { activeChars: next.chars, riftTier: 1, riftBest: 1 },
    added: next.added,
    label: next.group.label,
  };
}

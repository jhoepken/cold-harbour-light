import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/cw/drills';
import { nextTriplet, PRESETS } from '../src/cw/licw';
import {
  applyPass,
  DRILL_GROUP_LEN,
  DRILL_PROMPTS,
  evaluateDrill,
  makeDrill,
  ReadinessDrill,
} from '../src/game/readiness';

const POOL = ['R', 'E', 'A', 'T', 'I', 'N'];

describe('readiness drill generation', () => {
  it('makes 40 groups of 3 letters from the pool only', () => {
    const groups = makeDrill(POOL, mulberry32(1));
    expect(groups).toHaveLength(DRILL_PROMPTS);
    for (const g of groups) {
      expect(g).toHaveLength(DRILL_GROUP_LEN);
      for (const t of g) expect(POOL).toContain(t);
    }
  });

  it('balances letters across the drill', () => {
    for (const pool of [POOL, ['R', 'E', 'A'], ['R', 'E', 'A', 'T', 'I', 'N', 'P']]) {
      const counts: Record<string, number> = {};
      for (const t of makeDrill(pool, mulberry32(4)).flat()) counts[t] = (counts[t] ?? 0) + 1;
      const values = pool.map((p) => counts[p] ?? 0);
      expect(Math.max(...values) - Math.min(...values)).toBeLessThanOrEqual(1);
    }
  });

  it('is deterministic for a seed and varies between seeds', () => {
    expect(makeDrill(POOL, mulberry32(9))).toEqual(makeDrill(POOL, mulberry32(9)));
    expect(makeDrill(POOL, mulberry32(9))).not.toEqual(makeDrill(POOL, mulberry32(10)));
  });
});

describe('readiness scoring', () => {
  it('passes at exactly 90 % overall with every letter at 80 % or better', () => {
    const stats: Record<string, { hits: number; misses: number }> = {};
    for (const t of ['A', 'B', 'C', 'D', 'E']) stats[t] = { hits: 8, misses: 2 }; // 80 %
    for (const t of ['F', 'G', 'H', 'I', 'J']) stats[t] = { hits: 10, misses: 0 };
    const r = evaluateDrill(stats);
    expect(r.overall).toBeCloseTo(0.9);
    expect(r.pass).toBe(true);
    expect(r.weak).toEqual([]);
  });

  it('fails below 90 % overall', () => {
    const r = evaluateDrill({ A: { hits: 17, misses: 3 }, B: { hits: 18, misses: 2 } });
    expect(r.overall).toBeCloseTo(0.875);
    expect(r.pass).toBe(false);
  });

  it('one weak letter fails the check even with a high overall score', () => {
    const r = evaluateDrill({
      A: { hits: 30, misses: 0 },
      B: { hits: 30, misses: 0 },
      C: { hits: 7, misses: 3 }, // 70 %
      D: { hits: 3, misses: 1 }, // 75 %
    });
    expect(r.overall).toBeGreaterThan(0.9);
    expect(r.pass).toBe(false);
    expect(r.weak).toEqual(['C', 'D']);
  });

  it('an empty drill does not pass', () => {
    expect(evaluateDrill({}).pass).toBe(false);
  });
});

describe('ReadinessDrill', () => {
  it('scores each letter, advances per group and finishes after 40 groups', () => {
    const d = new ReadinessDrill(POOL, mulberry32(2));
    let answers = 0;
    while (!d.done) {
      const exp = d.expected()!;
      const res = d.answer(answers % 10 === 0 ? 'Q' : exp)!; // 1 in 10 wrong
      expect(res.expected).toBe(exp);
      answers++;
      expect(res.groupDone).toBe(answers % 3 === 0);
    }
    expect(answers).toBe(120);
    expect(d.answer('E')).toBeUndefined();
    const r = d.result();
    expect(r.total).toBe(120);
    expect(r.correct).toBe(108);
    expect(r.overall).toBeCloseTo(0.9);
  });

  it('tracks marks within the current group', () => {
    const d = new ReadinessDrill(POOL, mulberry32(3));
    d.answer(d.expected());
    d.answer('Q');
    expect(d.marks).toEqual([true, false]);
    d.answer(d.expected());
    expect(d.marks).toEqual([]);
    expect(d.position).toBe(1);
  });

  it('a perfect drill passes and unlocks the next triplet', () => {
    const d = new ReadinessDrill(POOL, mulberry32(5));
    while (!d.done) d.answer(d.expected());
    expect(d.result().pass).toBe(true);
    expect(nextTriplet(POOL)?.added).toEqual(['P', 'G', 'S']);
  });
});

describe('applyPass', () => {
  it('adds the next triplet to the old letters and restarts Storm Shift at tier 1', () => {
    const out = applyPass({ activeChars: [...POOL], riftTier: 9, riftBest: 12 })!;
    expect(out.next).toEqual({
      activeChars: ['R', 'E', 'A', 'T', 'I', 'N', 'P', 'G', 'S'],
      riftTier: 1,
      riftBest: 1,
    });
    expect(out.added).toEqual(['P', 'G', 'S']);
    expect(out.label).toBe('BC1 G3');
  });

  it('does nothing when every LICW group is active', () => {
    expect(
      applyPass({ activeChars: [...PRESETS.ALL.chars], riftTier: 4, riftBest: 4 }),
    ).toBeUndefined();
  });
});

describe('drill replays', () => {
  it('letters copied after a replay get half credit; earlier ones keep full credit', () => {
    const d = new ReadinessDrill(POOL, mulberry32(8));
    const g = d.current!;
    expect(d.answer(g[0])).toMatchObject({ correct: true, credit: 1 });
    d.replay();
    expect(d.answer(g[1])).toMatchObject({ correct: true, credit: 0.5 });
    expect(d.answer('Q')).toMatchObject({ correct: false, credit: 0 });
    expect(d.replays).toBe(1);
    // the next group starts with full credit again
    expect(d.answer(d.expected())).toMatchObject({ credit: 1 });
    const r = d.result();
    expect(r.correct).toBeCloseTo(2.5);
    expect(r.total).toBe(4);
  });
});

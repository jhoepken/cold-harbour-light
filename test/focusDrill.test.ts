import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/cw/drills';
import {
  accuracyOn,
  FOCUS_GROUP_LEN,
  FOCUS_PROMPTS,
  makeFocusDrill,
  OTHER_SHARE,
  weakLetters,
} from '../src/game/focusDrill';
import { emptyStats, recordAttempt, type Skill } from '../src/stats/charStats';

const NOW = Date.UTC(2026, 11, 31, 12);

function withResults(results: Record<string, [number, number]>, skill: Skill = 'copy') {
  const s = emptyStats();
  for (const [token, [hits, misses]] of Object.entries(results)) {
    for (let i = 0; i < hits; i++) recordAttempt(s, { token, skill, correct: true, at: NOW });
    for (let i = 0; i < misses; i++) recordAttempt(s, { token, skill, correct: false, at: NOW });
  }
  return s;
}

describe('weakLetters', () => {
  it('picks active letters below 90 % with enough attempts, worst first, up to five', () => {
    const s = withResults({
      A: [2, 8], // 20 %
      R: [6, 4], // 60 %
      E: [9, 1], // 90 % → not weak
      T: [1, 1], // too few attempts
      W: [0, 10], // not active
      I: [7, 3], // 70 %
      N: [8, 2], // 80 %
      S: [5, 5], // 50 %
      G: [4, 6], // 40 %
    });
    const active = ['R', 'E', 'A', 'T', 'I', 'N', 'S', 'G'];
    expect(weakLetters(s, 'copy', active)).toEqual(['A', 'G', 'S', 'R', 'I']);
    expect(weakLetters(s, 'send', active)).toEqual([]);
  });

  it('uses the stats of the requested skill only', () => {
    const s = withResults({ A: [0, 5] }, 'send');
    expect(weakLetters(s, 'send', ['A'])).toEqual(['A']);
    expect(weakLetters(s, 'copy', ['A'])).toEqual([]);
  });
});

describe('makeFocusDrill', () => {
  const weak = ['A', 'R'];
  const others = ['E', 'T', 'I', 'N'];

  it('makes 25 groups of 3, each with a weak letter', () => {
    const groups = makeFocusDrill(weak, others, mulberry32(1));
    expect(groups).toHaveLength(FOCUS_PROMPTS);
    for (const g of groups) {
      expect(g).toHaveLength(FOCUS_GROUP_LEN);
      expect(g.some((t) => weak.includes(t))).toBe(true);
      for (const t of g) expect([...weak, ...others]).toContain(t);
    }
  });

  it('uses about two thirds weak letters, spread evenly', () => {
    const letters = makeFocusDrill(weak, others, mulberry32(2)).flat();
    const total = letters.length;
    const fromOthers = letters.filter((t) => others.includes(t)).length;
    expect(fromOthers).toBe(Math.round(total * OTHER_SHARE));
    const a = letters.filter((t) => t === 'A').length;
    const r = letters.filter((t) => t === 'R').length;
    expect(Math.abs(a - r)).toBeLessThanOrEqual(2);
  });

  it('uses only weak letters without others, and nothing without weak letters', () => {
    expect(
      makeFocusDrill(['Q'], [], mulberry32(3))
        .flat()
        .every((t) => t === 'Q'),
    ).toBe(true);
    expect(makeFocusDrill([], others, mulberry32(3))).toEqual([]);
  });

  it('is deterministic for a seed', () => {
    expect(makeFocusDrill(weak, others, mulberry32(9))).toEqual(
      makeFocusDrill(weak, others, mulberry32(9)),
    );
  });
});

describe('accuracyOn', () => {
  it('pools accuracy over the given letters', () => {
    const s = withResults({ A: [1, 3], R: [3, 1], E: [10, 0] });
    expect(accuracyOn(s, 'copy', ['A', 'R'])).toBeCloseTo(0.5);
    expect(accuracyOn(s, 'send', ['A'])).toBeUndefined();
  });
});

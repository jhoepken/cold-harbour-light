import { describe, expect, it } from 'vitest';
import { parisTimings } from '../src/cw/timing';
import { tokensToToneSchedule } from '../src/cw/schedule';

describe('parisTimings', () => {
  it('uses 1200/wpm ms per dit', () => {
    const t = parisTimings(20);
    expect(t.dit).toBe(60);
    expect(t.dah).toBe(180);
    expect(t.elementGap).toBe(60);
  });

  it('uses standard 3/7 dit gaps without Farnsworth', () => {
    for (const wpm of [5, 12, 20, 35]) {
      const t = parisTimings(wpm, wpm);
      expect(t.charGap).toBeCloseTo(t.dit * 3, 6);
      expect(t.wordGap).toBeCloseTo(t.dit * 7, 6);
    }
  });

  it('matches the ARRL Farnsworth values at 18/10', () => {
    const t = parisTimings(18, 10);
    // ta = (60*18 - 37.2*10) / (18*10) = 3.9333 s
    expect(t.charGap).toBeCloseTo((3 * 3.9333333 * 1000) / 19, 0);
    expect(t.wordGap).toBeCloseTo((7 * 3.9333333 * 1000) / 19, 0);
  });

  it('clamps effective speed to character speed', () => {
    expect(parisTimings(15, 30)).toEqual(parisTimings(15, 15));
  });

  it('sends one PARIS word in 60/s seconds at effective speed s', () => {
    for (const [c, s] of [
      [20, 20],
      [18, 10],
      [25, 8],
      [15, 12],
    ] as const) {
      const t = parisTimings(c, s);
      const sched = tokensToToneSchedule([...'PARIS'], t);
      expect(sched.totalMs + t.wordGap).toBeCloseTo(60000 / s, 0);
    }
  });
});

import { describe, expect, it } from 'vitest';
import { earliestStart, tokensToToneSchedule } from '../src/cw/schedule';
import { parisTimings } from '../src/cw/timing';

const t = parisTimings(20); // dit = 60

describe('tokensToToneSchedule', () => {
  it('schedules A as dit, gap, dah', () => {
    expect(tokensToToneSchedule(['A'], t)).toEqual({
      segments: [
        { on: 0, off: 60 },
        { on: 120, off: 300 },
      ],
      totalMs: 300,
    });
  });

  it('inserts a char gap between tokens', () => {
    const s = tokensToToneSchedule(['E', 'T'], t);
    expect(s.segments).toEqual([
      { on: 0, off: 60 },
      { on: 240, off: 420 },
    ]);
  });

  it('keeps prosigns as one unspaced token', () => {
    const s = tokensToToneSchedule(['AR'], t);
    expect(s.segments).toHaveLength(5);
    expect(s.totalMs).toBe(60 + 60 + 180 + 60 + 60 + 60 + 180 + 60 + 60);
  });

  it('uses a word gap for spaces and ignores leading/unknown tokens', () => {
    const s = tokensToToneSchedule([' ', 'E', ' ', 'E', '#'], t);
    expect(s.segments).toEqual([
      { on: 0, off: 60 },
      { on: 480, off: 540 },
    ]);
  });

  it('is empty for no tokens', () => {
    expect(tokensToToneSchedule([], t)).toEqual({ segments: [], totalMs: 0 });
  });
});

describe('earliestStart', () => {
  it('uses the lead-in when nothing played before or the last call ended long ago', () => {
    expect(earliestStart(10, 0.08, undefined, 1.3)).toBeCloseTo(10.08);
    expect(earliestStart(10, 0.08, 5, 1.3)).toBeCloseTo(10.08);
  });

  it('waits a word gap after the previous transmission ended', () => {
    expect(earliestStart(10, 0.08, 9.8, 1.3)).toBeCloseTo(11.1);
    // previous call cut off just now
    expect(earliestStart(10, 0.08, 10, parisTimings(20).wordGap / 1000)).toBeCloseTo(10.42);
  });
});

import { describe, expect, it } from 'vitest';
import { isKeyedAt, tokensToToneSchedule } from '../src/cw/schedule';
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

describe('isKeyedAt (repeating visual Morse)', () => {
  const a = tokensToToneSchedule(['A'], t); // dit 0-60, dah 120-300, total 300

  it('follows the schedule and repeats after the gap', () => {
    const gap = 420;
    expect(isKeyedAt(a, 30, gap)).toBe(true);
    expect(isKeyedAt(a, 90, gap)).toBe(false);
    expect(isKeyedAt(a, 200, gap)).toBe(true);
    expect(isKeyedAt(a, 500, gap)).toBe(false); // in the repeat gap
    expect(isKeyedAt(a, 720 + 30, gap)).toBe(true); // second repeat
  });

  it('is dark before the start and for empty schedules', () => {
    expect(isKeyedAt(a, -10, 420)).toBe(false);
    expect(isKeyedAt(tokensToToneSchedule([], t), 10, 420)).toBe(false);
  });
});

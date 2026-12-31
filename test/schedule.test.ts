import { describe, expect, it } from 'vitest';
import {
  earliestStart,
  tokenEndsMs,
  tokensToToneSchedule,
  transmissionEnd,
} from '../src/cw/schedule';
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

describe('transmissionEnd', () => {
  it('a call stopped before it started keeps the previous end (no cascading delays)', () => {
    expect(transmissionEnd(10, 11.3, 12, 9.9)).toBe(9.9);
    expect(transmissionEnd(10, 11.3, 12, undefined)).toBeUndefined();
  });

  it('a call cut off mid-way ended now; a finished one at its scheduled end', () => {
    expect(transmissionEnd(11.5, 11.3, 12, 9.9)).toBe(11.5);
    expect(transmissionEnd(12.04, 11.3, 12, 9.9)).toBe(12);
  });

  it('repeated restarts during the gap never push the start further out', () => {
    let lastEnd: number | undefined = 10; // previous call ended at t=10
    const gap = 2.7;
    let start = 0;
    for (let now = 10.1; now < 11; now += 0.06) {
      // restart: the waiting call is cancelled before it sounds, then rescheduled
      start = earliestStart(now, 0.08, lastEnd, gap);
      lastEnd = transmissionEnd(now + 0.01, start, start + 1, lastEnd);
    }
    expect(start).toBeCloseTo(12.7);
  });
});

describe('tokenEndsMs', () => {
  it('gives the end of each letter in a call', () => {
    // 20 wpm: E = 60; gap 180; T = 180 → E ends 60, T ends 420
    expect(tokenEndsMs(['E', 'T'], t)).toEqual([60, 420]);
    expect(tokenEndsMs([], t)).toEqual([]);
  });
});

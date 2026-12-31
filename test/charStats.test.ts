import { describe, expect, it } from 'vitest';
import {
  ATTEMPT_CAP,
  combinedStats,
  dailyTrend,
  dayKey,
  DAYS_KEPT,
  emptyStats,
  formatAgo,
  loadStats,
  MAX_RT_MS,
  recordAttempt,
  saveStats,
  statRows,
  STATS_KEY,
  summary,
} from '../src/stats/charStats';

const NOW = new Date(2026, 11, 31, 15, 0, 0).getTime();
const H = 3_600_000;
const D = 24 * H;

describe('character stats', () => {
  it('tracks copy and send separately with confusions, response time and last practised', () => {
    const s = emptyStats();
    recordAttempt(s, { token: 'A', skill: 'copy', correct: true, responseMs: 400, at: NOW - H });
    recordAttempt(s, {
      token: 'A',
      skill: 'copy',
      correct: false,
      given: 'R',
      responseMs: 800,
      at: NOW,
    });
    recordAttempt(s, { token: 'A', skill: 'send', correct: false, given: '?', at: NOW - D });
    expect(s.chars.A!.copy).toMatchObject({
      hits: 1,
      misses: 1,
      confusions: { R: 1 },
      rtCount: 2,
      rtSumMs: 1200,
      lastAt: NOW,
    });
    expect(s.chars.A!.send).toMatchObject({
      hits: 0,
      misses: 1,
      confusions: { '?': 1 },
      rtCount: 0,
    });
  });

  it('counts partial credit (copied after a replay) as half right', () => {
    const s = emptyStats();
    recordAttempt(s, { token: 'A', skill: 'copy', correct: true, credit: 0.5, at: NOW });
    expect(s.chars.A!.copy).toMatchObject({ hits: 0.5, misses: 0.5 });
    expect(dailyTrend(s, 'copy', 1, NOW)[0]).toMatchObject({ attempts: 1, accuracy: 0.5 });
  });

  it('ignores absurd response times and self-confusions', () => {
    const s = emptyStats();
    recordAttempt(s, {
      token: 'E',
      skill: 'copy',
      correct: true,
      responseMs: MAX_RT_MS + 1,
      at: NOW,
    });
    recordAttempt(s, { token: 'E', skill: 'copy', correct: true, responseMs: -5, at: NOW });
    recordAttempt(s, { token: 'E', skill: 'copy', correct: false, given: 'E', at: NOW });
    expect(s.chars.E!.copy).toMatchObject({ rtCount: 0, confusions: {} });
  });

  it('keeps recent results: counts are scaled down past the cap', () => {
    const s = emptyStats();
    for (let i = 0; i < 200; i++) {
      recordAttempt(s, {
        token: 'T',
        skill: 'send',
        correct: i >= 100,
        given: 'N',
        responseMs: 500,
        at: NOW,
      });
    }
    const t = s.chars.T!.send!;
    expect(t.hits + t.misses).toBeCloseTo(ATTEMPT_CAP, 6);
    expect(t.hits / (t.hits + t.misses)).toBeGreaterThan(0.75); // recent all-correct run dominates
    expect(t.rtCount).toBeCloseTo(ATTEMPT_CAP, 6);
    expect(t.rtSumMs / t.rtCount).toBeCloseTo(500);
  });

  it('keeps a daily trend and drops days older than the window', () => {
    const s = emptyStats();
    recordAttempt(s, { token: 'A', skill: 'copy', correct: true, at: NOW - (DAYS_KEPT + 5) * D });
    recordAttempt(s, { token: 'A', skill: 'copy', correct: true, at: NOW - D });
    recordAttempt(s, { token: 'A', skill: 'copy', correct: false, at: NOW });
    recordAttempt(s, { token: 'A', skill: 'send', correct: true, at: NOW });
    expect(Object.keys(s.days)).toEqual([dayKey(NOW - D), dayKey(NOW)]);
    const trend = dailyTrend(s, 'copy', 3, NOW);
    expect(trend.map((d) => d.attempts)).toEqual([0, 1, 1]);
    expect(trend[2]!.accuracy).toBe(0);
    expect(dailyTrend(s, 'both', 1, NOW)[0]).toMatchObject({ attempts: 2, hits: 1, accuracy: 0.5 });
  });

  it('combines copy and send for weak-character weighting', () => {
    const s = emptyStats();
    recordAttempt(s, { token: 'R', skill: 'copy', correct: true, at: NOW });
    recordAttempt(s, { token: 'R', skill: 'send', correct: false, at: NOW });
    expect(combinedStats(s)).toEqual({ R: { hits: 1, misses: 1 } });
  });

  it('builds table rows: worst first or course order, with unpractised active letters', () => {
    const s = emptyStats();
    for (let i = 0; i < 4; i++)
      recordAttempt(s, { token: 'A', skill: 'copy', correct: i > 0, given: 'R', at: NOW });
    for (let i = 0; i < 4; i++)
      recordAttempt(s, { token: 'R', skill: 'copy', correct: i > 1, given: 'W', at: NOW });
    recordAttempt(s, { token: 'E', skill: 'send', correct: false, given: 'I', at: NOW });
    const worstCopy = statRows(s, 'copy', 'worst', ['R', 'E', 'A', 'T']);
    expect(worstCopy.map((r) => r.token)).toEqual(['R', 'A', 'E', 'T']); // E/T unpractised in copy
    expect(worstCopy[0]).toMatchObject({
      accuracy: 0.5,
      attempts: 4,
      confusions: [{ token: 'W', count: 2 }],
    });
    expect(statRows(s, 'both', 'course').map((r) => r.token)).toEqual(['R', 'E', 'A']);
    expect(statRows(s, 'send', 'worst').map((r) => r.token)).toEqual(['E']);
  });

  it('summarizes attempts, accuracy and today', () => {
    const s = emptyStats();
    recordAttempt(s, { token: 'A', skill: 'copy', correct: true, at: NOW - 2 * D });
    recordAttempt(s, { token: 'A', skill: 'copy', correct: false, at: NOW });
    expect(summary(s, 'copy', NOW)).toEqual({ attempts: 2, accuracy: 0.5, today: 1 });
    expect(summary(s, 'send', NOW)).toEqual({ attempts: 0, accuracy: undefined, today: 0 });
  });

  it('formats last practised', () => {
    expect(formatAgo(undefined, NOW)).toBe('never');
    expect(formatAgo(NOW - 10_000, NOW)).toBe('just now');
    expect(formatAgo(NOW - 5 * 60_000, NOW)).toBe('5 min ago');
    expect(formatAgo(NOW - 3 * H, NOW)).toBe('3 h ago');
    expect(formatAgo(NOW - 2 * D, NOW)).toBe('2 d ago');
  });

  it('round-trips through storage and ignores junk', () => {
    const data = new Map<string, string>();
    const store = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
    };
    const s = recordAttempt(emptyStats(), { token: 'A', skill: 'copy', correct: true, at: NOW });
    saveStats(store, s);
    expect(loadStats(store)).toEqual(s);
    data.set(STATS_KEY, '{"version":2}');
    expect(loadStats(store)).toEqual(emptyStats());
    data.set(STATS_KEY, 'nope');
    expect(loadStats(store)).toEqual(emptyStats());
  });
});

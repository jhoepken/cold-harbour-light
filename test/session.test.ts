import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/cw/drills';
import { enemySpeed, maxEnemies, spawnInterval } from '../src/game/enemy';
import {
  accuracyBand,
  formatClock,
  rankStats,
  Session,
  type SessionConfig,
  type SessionEvent,
} from '../src/game/session';
import { nextTriplet, PRESETS } from '../src/cw/licw';

const cfg = (over: Partial<SessionConfig> = {}): SessionConfig => ({
  mode: 'SEND',
  targetKind: 'RANDOM',
  pool: ['E'],
  enemySpeed: 2,
  ...over,
});

describe('formulas', () => {
  it('match the prototype', () => {
    expect(enemySpeed(2, 1, 1)).toBeCloseTo(0.074);
    expect(enemySpeed(2, 3, 3)).toBeCloseTo((0.042 + 0.032 + 0.016) / 1.5);
    expect(maxEnemies(1)).toBe(2);
    expect(maxEnemies(20)).toBe(5);
    expect(spawnInterval(1)).toBeCloseTo(3.45);
    expect(spawnInterval(30)).toBe(1.8);
  });
});

describe('Session', () => {
  it('spawns the first enemy after 0.2 s', () => {
    const s = new Session(cfg(), mulberry32(1));
    expect(s.update(0.1)).toEqual([]);
    const ev = s.update(0.15);
    expect(ev[0]?.type).toBe('spawned');
    expect(s.enemies).toHaveLength(1);
    expect(s.expected()).toBe('E');
  });

  it('locks the closest enemy', () => {
    const s = new Session(cfg(), mulberry32(1));
    s.update(0.3);
    s.update(4);
    expect(s.enemies).toHaveLength(2);
    expect(s.locked()).toBe(s.enemies[0]);
  });

  it('destroys on correct answer and grows combo/score', () => {
    const s = new Session(cfg(), mulberry32(1));
    s.update(0.3);
    const ev = s.answer('E', 'SEND');
    expect(ev.map((e) => e.type)).toEqual(['tokenHit', 'destroyed']);
    expect(s.score).toBe(100);
    expect(s.combo).toBe(2);
    expect(s.enemies).toHaveLength(0);
    expect(s.charStats.E).toEqual({ hits: 1, misses: 0 });
  });

  it('miss resets combo and records the expected char', () => {
    const s = new Session(cfg(), mulberry32(1));
    s.update(0.3);
    s.answer('E', 'SEND');
    s.update(4);
    expect(s.answer('T', 'SEND')).toMatchObject([{ type: 'miss', expected: 'E', reset: false }]);
    expect(s.answer(undefined, 'SEND')[0]?.type).toBe('miss');
    expect(s.combo).toBe(1);
    expect(s.accuracy).toBe(33);
    expect(s.charStats.E).toEqual({ hits: 1, misses: 2 });
  });

  it('ignores answers from the wrong input channel or without targets', () => {
    const s = new Session(cfg({ mode: 'RECEIVE' }), mulberry32(1));
    expect(s.answer('E', 'RECEIVE')).toEqual([]);
    s.update(0.3);
    expect(s.answer('E', 'SEND')).toEqual([]);
    expect(s.answer('E', 'RECEIVE')[0]?.type).toBe('tokenHit');
  });

  it('multi-token targets advance one token at a time', () => {
    const s = new Session(cfg({ minChars: 2, maxChars: 3, pool: ['E'] }), mulberry32(3));
    s.update(0.3);
    const e = s.locked()!;
    const n = e.tokens.length;
    for (let i = 0; i < n - 1; i++)
      expect(s.answer('E', 'SEND').map((x) => x.type)).toEqual(['tokenHit']);
    expect(s.answer('E', 'SEND').at(-1)).toEqual({ type: 'destroyed', enemy: e, points: 100 * n });
  });

  it('advances the wave every 8 kills and caps combo at 12', () => {
    const s = new Session(cfg(), mulberry32(1));
    let waveUps = 0;
    for (let i = 0; i < 16; i++) {
      s.update(5);
      waveUps += s.answer('E', 'SEND').filter((e) => e.type === 'waveUp').length;
    }
    expect(s.destroyed).toBe(16);
    expect(s.wave).toBe(3);
    expect(waveUps).toBe(2);
    expect(s.combo).toBe(12);
  });

  it('damages the player and ends the game when lives run out', () => {
    const s = new Session(cfg({ lives: 2 }), mulberry32(1));
    const types: string[] = [];
    for (let i = 0; i < 2000 && !s.over; i++) types.push(...s.update(0.05).map((e) => e.type));
    expect(types.filter((t) => t === 'damage')).toHaveLength(2);
    expect(types.at(-1)).toBe('gameOver');
    expect(s.lives).toBe(0);
    expect(s.update(1)).toEqual([]);
    expect(s.answer('E', 'SEND')).toEqual([]);
  });

  it('MIXED produces both enemy modes', () => {
    const s = new Session(cfg({ mode: 'MIXED' }), mulberry32(7));
    const modes = new Set<string>();
    for (let i = 0; i < 40; i++) {
      s.update(5);
      modes.add(s.locked()!.mode);
      s.answer('E', s.locked()!.mode);
    }
    expect(modes).toEqual(new Set(['SEND', 'RECEIVE']));
  });
});

describe('rankStats', () => {
  it('sorts highest error first', () => {
    const r = rankStats({
      A: { hits: 9, misses: 1 },
      B: { hits: 1, misses: 3 },
      C: { hits: 5, misses: 5 },
    });
    expect(r.map((x) => x.token)).toEqual(['B', 'C', 'A']);
    expect(r[0]!.pct).toBe(25);
    expect(accuracyBand(25)).toBe('bad');
    expect(accuracyBand(70)).toBe('ok');
    expect(accuracyBand(90)).toBe('good');
  });
});

describe('answer events for statistics', () => {
  it('report the input channel and the wrong answer given', () => {
    const s = new Session(cfg({ mode: 'MIXED' }), mulberry32(7));
    s.update(0.3);
    const target = s.locked()!;
    const ch = target.mode;
    expect(s.answer('T', ch)).toMatchObject([{ type: 'miss', given: 'T', source: ch }]);
    expect(s.answer(undefined, ch)).toMatchObject([{ type: 'miss', given: undefined, source: ch }]);
    expect(s.answer('E', ch)[0]).toMatchObject({
      type: 'tokenHit',
      token: 'E',
      source: ch,
      index: 0,
    });
  });
});

describe('replay penalty', () => {
  it('costs 50 × combo points (never below 0) and only for receive calls', () => {
    const s = new Session(cfg({ mode: 'RECEIVE' }), mulberry32(1));
    s.update(0.3);
    const v = s.locked()!;
    expect(s.replay()).toEqual([{ type: 'replay', enemy: v, penalty: 0 }]); // score 0
    s.score = 1000;
    s.combo = 3;
    expect(s.replay()[0]).toMatchObject({ penalty: 150 });
    expect(s.score).toBe(850);
    expect(s.stats.replays).toBe(2);
    const send = new Session(cfg({ mode: 'SEND' }), mulberry32(1));
    send.update(0.3);
    expect(send.replay(send.locked())).toEqual([]);
  });

  it('gives half credit to letters copied after the replay', () => {
    const s = new Session(cfg({ mode: 'RECEIVE', minChars: 3, maxChars: 3 }), mulberry32(1));
    s.update(0.3);
    const v = s.locked()!;
    expect(s.answer('E', 'RECEIVE')[0]).toMatchObject({ type: 'tokenHit', credit: 1 });
    s.replay();
    expect(s.answer('E', 'RECEIVE')[0]).toMatchObject({ credit: 0.5 });
    expect(s.answer('E', 'RECEIVE')[0]).toMatchObject({ credit: 0.5 });
    expect(v.replayFrom).toBe(1);
    expect(s.charStats.E).toEqual({ hits: 2, misses: 1 });
    expect(s.stats.halfCredits).toBe(2);
    expect(s.accuracy).toBe(67); // (3 - 2 × 0.5) / 3
  });
});

describe('send mistakes', () => {
  it('reset a SEND enemy to its first character', () => {
    const s = new Session(cfg({ minChars: 3, maxChars: 3, pool: ['E'] }), mulberry32(5));
    s.update(0.3);
    const e = s.locked()!;
    s.answer('E', 'SEND');
    s.answer('E', 'SEND');
    expect(e.tokenIndex).toBe(2);
    const ev = s.answer('T', 'SEND');
    expect(ev).toMatchObject([{ type: 'miss', enemy: e, expected: 'E', reset: true }]);
    expect(e.tokenIndex).toBe(0);
    expect(s.enemies).toContain(e);
    expect(s.stats.resets).toBe(1);
    // a miss on the first character is not counted as a reset
    expect(s.answer('T', 'SEND')).toMatchObject([{ reset: false }]);
    expect(s.stats.resets).toBe(1);
    // must now send all three again
    for (let i = 0; i < 2; i++)
      expect(s.answer('E', 'SEND').map((x) => x.type)).toEqual(['tokenHit']);
    expect(s.answer('E', 'SEND').at(-1)?.type).toBe('destroyed');
  });

  it('do not reset RECEIVE enemies', () => {
    const s = new Session(
      cfg({ mode: 'RECEIVE', minChars: 3, maxChars: 3, pool: ['E'] }),
      mulberry32(5),
    );
    s.update(0.3);
    const e = s.locked()!;
    s.answer('E', 'RECEIVE');
    s.answer('T', 'RECEIVE');
    expect(e.tokenIndex).toBe(1);
    expect(s.stats.resets).toBe(0);
  });
});

describe('run stats', () => {
  it('tracks elapsed time, counters, best combo, damage and CPM', () => {
    const s = new Session(cfg({ lives: 9 }), mulberry32(1));
    expect(s.charsPerMinute).toBe(0);
    s.update(0.3);
    s.answer('E', 'SEND');
    s.update(4);
    s.answer('E', 'SEND');
    s.update(4);
    s.answer('T', 'SEND');
    while (s.stats.damageTaken === 0) s.update(0.05);
    expect(s.stats.enemiesDestroyed).toBe(2);
    expect(s.stats.charsCorrect).toBe(2);
    expect(s.stats.charsWrong).toBe(1);
    expect(s.stats.bestCombo).toBe(3);
    expect(s.combo).toBe(1);
    expect(s.stats.elapsed).toBeGreaterThan(8);
    expect(s.charsPerMinute).toBe(Math.round((2 / s.stats.elapsed) * 60));
  });

  it('formatClock renders m:ss rounding up', () => {
    expect(formatClock(0)).toBe('0:00');
    expect(formatClock(59.2)).toBe('1:00');
    expect(formatClock(125)).toBe('2:05');
    expect(formatClock(-3)).toBe('0:00');
  });
});

describe('level timer', () => {
  const run = (s: Session, seconds: number): SessionEvent[] => {
    const out: SessionEvent[] = [];
    for (let t = 0; t < seconds; t += 0.05) out.push(...s.update(0.05));
    return out;
  };

  it('is off by default', () => {
    const s = new Session(cfg({ lives: 99 }), mulberry32(1));
    expect(s.levelTimeLeft).toBeUndefined();
    run(s, 5);
    expect(s.over).toBe(false);
  });

  it('STOP ends the run when time is up', () => {
    const s = new Session(cfg({ lives: 99, levelSeconds: 10, levelEnd: 'STOP' }), mulberry32(1));
    const ev = run(s, 10.5);
    expect(ev.at(-1)).toEqual({ type: 'gameOver', reason: 'timeUp' });
    expect(s.endReason).toBe('timeUp');
    expect(s.stats.levelsCleared).toBe(1);
  });

  it('NEXT adds the next triplet, clears the field and restarts the timer', () => {
    const s = new Session(
      cfg({ lives: 99, levelSeconds: 10, levelEnd: 'NEXT', pool: ['R', 'E', 'A'] }),
      mulberry32(1),
    );
    run(s, 9);
    expect(s.enemies.length).toBeGreaterThan(0);
    const ev = run(s, 1.5);
    expect(ev).toContainEqual({
      type: 'levelUp',
      level: 2,
      added: ['T', 'I', 'N'],
      label: 'BC1 G2',
    });
    expect(s.pool).toEqual(['R', 'E', 'A', 'T', 'I', 'N']);
    expect(s.level).toBe(2);
    expect(s.levelTimeLeft).toBeGreaterThan(8);
    expect(s.over).toBe(false);
    // the field is cleared at the moment of the level change
    const idx = ev.findIndex((e) => e.type === 'levelUp');
    expect(ev.slice(idx + 1).filter((e) => e.type === 'damage')).toEqual([]);
  });

  it('NEXT ends with allGroups when nothing is left', () => {
    const s = new Session(
      cfg({ lives: 99, levelSeconds: 5, levelEnd: 'NEXT', pool: [...PRESETS.ALL.chars] }),
      mulberry32(1),
    );
    expect(run(s, 6).at(-1)).toEqual({ type: 'gameOver', reason: 'allGroups' });
  });
});

describe('nextTriplet', () => {
  it('fills the first incomplete group in course order', () => {
    expect(nextTriplet(['R', 'E', 'A'])).toMatchObject({ added: ['T', 'I', 'N'] });
    expect(nextTriplet(['R', 'A'])).toMatchObject({ added: ['E'], chars: ['R', 'A', 'E'] });
    expect(nextTriplet(['K', 'M', 'Y'])?.group.id).toBe('BC1_1');
    expect(nextTriplet(PRESETS.ALL.chars)).toBeUndefined();
  });
});

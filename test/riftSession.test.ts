import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/cw/drills';
import type { RiftConfig } from '../src/game/riftGenerator';
import { BUOY_MAX_WAIT, MAX_LULL, RiftSession } from '../src/game/riftSession';
import type { SessionConfig, SessionEvent } from '../src/game/session';
import { HISTORY_CAP, loadHistory, mergeHistory, saveHistory } from '../src/settings/history';

const cfg = (over: Partial<SessionConfig> = {}): SessionConfig => ({
  mode: 'SEND',
  targetKind: 'RANDOM',
  pool: ['E', 'T'],
  enemySpeed: 1,
  lives: 99,
  ...over,
});

const rift = (over: Partial<RiftConfig> = {}): RiftConfig => ({
  seed: 42,
  stormTier: 1,
  enabledChars: ['E', 'T'],
  weakCharWeights: {},
  charWpm: 20,
  effWpm: 20,
  mode: 'SEND',
  ...over,
});

/** Clear every targetable vessel perfectly until something happens. */
function autoplay(s: RiftSession, seconds: number, mode: 'SEND' | 'RECEIVE' = 'SEND') {
  const events: SessionEvent[] = [];
  for (let t = 0; t < seconds && !s.over; t += 0.05) {
    events.push(...s.update(0.05));
    for (let guard = 0; guard < 50; guard++) {
      const l = s.locked();
      if (!l || s.over) break;
      events.push(...s.answer(l.tokens[l.tokenIndex], l.mode ?? mode));
    }
  }
  return events;
}

describe('RiftSession', () => {
  it('plays the plan, fills progress, summons and clears the guardian', () => {
    const s = new RiftSession(cfg(), rift(), mulberry32(1));
    expect(s.levelTimeLeft).toBe(s.plan.timeLimit);
    const ev = autoplay(s, 600);
    const types = ev.map((e) => e.type);
    expect(types).toContain('progress');
    expect(types.indexOf('guardian')).toBeGreaterThan(types.lastIndexOf('progress'));
    expect(s.progress).toBe(100);
    expect(ev.at(-1)).toEqual({ type: 'gameOver', reason: 'shiftCleared' });
    expect(s.endReason).toBe('shiftCleared');
  });

  it('fails the shift when the timer runs out', () => {
    const s = new RiftSession(cfg(), rift(), mulberry32(1));
    const ev: SessionEvent[] = [];
    for (let t = 0; t < s.plan.timeLimit + 1 && !s.over; t += 0.5) ev.push(...s.update(0.5));
    expect(ev.at(-1)).toEqual({ type: 'gameOver', reason: 'shiftFailed' });
  });

  it('extends the storm when vessels were lost before 100 %', () => {
    const s = new RiftSession(cfg(), rift(), mulberry32(1));
    const planned = s.plan.events.length - 1;
    let spawned = 0;
    for (let t = 0; t < 400 && !s.over; t += 0.1) {
      spawned += s.update(0.1).filter((e) => e.type === 'spawned').length;
    }
    expect(spawned).toBeGreaterThan(planned);
    expect(s.progress).toBe(0);
  });

  it('receive audio: only one transmitter, others are on standby and not targetable', () => {
    const s = new RiftSession(
      cfg({ mode: 'RECEIVE' }),
      rift({ mode: 'RECEIVE', stormTier: 16, seed: 3 }),
      mulberry32(1),
    );
    let maxWaiting = 0;
    for (let t = 0; t < 60 && !s.over; t += 0.05) {
      s.update(0.05);
      const rec = s.enemies.filter((e) => e.mode === 'RECEIVE');
      const tx = s.transmitter();
      if (rec.length > 0) expect(tx).toBeDefined();
      for (const e of rec) if (e !== tx) expect(s.locked()).not.toBe(e);
      maxWaiting = Math.max(maxWaiting, rec.length - 1);
      // copy the transmitter now and then so the channel hands off
      if (tx && Math.round(t * 20) % 60 === 0) {
        for (const tok of tx.tokens.slice(tx.tokenIndex)) s.answer(tok, 'RECEIVE');
      }
    }
    expect(maxWaiting).toBeGreaterThan(0);
  });

  it('receive buoys transmit through the audio queue and jump it at hand-off', () => {
    const s = new RiftSession(cfg({ mode: 'RECEIVE' }), rift({ mode: 'RECEIVE' }), mulberry32(1));
    s.update(2.1);
    const vessel = s.transmitter()!;
    expect(vessel.kind).toBe('vessel');
    // another vessel and a buoy arrive while the first vessel holds the channel
    const mk = (id: number, kind: 'vessel' | 'buoy', z: number) => ({
      ...vessel,
      id,
      kind,
      z,
      tokens: ['E'],
      tokenIndex: 0,
      txSince: undefined,
      spawnedAt: s.stats.elapsed,
      buff: kind === 'buoy' ? ('turbo' as const) : undefined,
      speed: 0,
    });
    const other = mk(500, 'vessel', 0.9);
    const buoy = mk(501, 'buoy', 0.22);
    s.enemies.push(other, buoy);
    s.queue.add(other.id);
    s.queue.add(buoy.id);
    // standby buoy: not targetable, its letter can't be answered yet
    expect(s.answer('E', 'RECEIVE', s.locked()).some((e) => e.type === 'buff')).toBe(false);
    // clear the transmitting vessel: the buoy gets the channel before the closer vessel
    s.enemies = s.enemies.filter((e) => e !== vessel);
    s.queue.remove(vessel.id, (id) => (id === buoy.id ? 10 : 0.9));
    s.update(0.05);
    expect(s.transmitter()).toBe(buoy);
    expect(buoy.txSince).toBeCloseTo(s.stats.elapsed, 5);
    // its lifetime and quick-clear bonus run from the start of transmission
    for (let t = 0; t < 5; t += 0.05) s.update(0.05);
    const ev = s.answer('E', 'RECEIVE', buoy);
    expect(ev).toContainEqual({ type: 'buff', buff: 'turbo', seconds: 10 });
    expect(s.transmitter()).toBe(other);
  });

  it('a receive buoy that never gets the channel drifts off after the max wait', () => {
    const s = new RiftSession(cfg({ mode: 'RECEIVE' }), rift({ mode: 'RECEIVE' }), mulberry32(1));
    s.update(2.1);
    const holder = s.transmitter()!;
    holder.speed = 0;
    const buoy = {
      ...holder,
      id: 777,
      kind: 'buoy' as const,
      z: 0.22,
      speed: 0,
      txSince: undefined,
      spawnedAt: s.stats.elapsed,
    };
    s.enemies.push(buoy);
    s.queue.add(buoy.id);
    const ev: SessionEvent[] = [];
    for (let t = 0; t < BUOY_MAX_WAIT + 1; t += 0.1) ev.push(...s.update(0.1));
    expect(ev).toContainEqual({ type: 'expired', enemy: buoy });
    expect(s.queue.has(buoy.id)).toBe(false);
  });

  it('a letter that matches a buoy (but not the target) clears the buoy, not a miss', () => {
    const s = new RiftSession(
      cfg({ pool: ['E', 'T', 'M'] }),
      rift({ enabledChars: ['E', 'T', 'M'] }),
      mulberry32(1),
    );
    s.update(2.1);
    const vessel = s.locked()!;
    const expected = vessel.tokens[vessel.tokenIndex]!;
    const other = ['E', 'T', 'M'].find((c) => c !== expected)!;
    const buoy = {
      ...vessel,
      id: 999,
      kind: 'buoy' as const,
      tokens: [other],
      tokenIndex: 0,
      z: 0.22,
      speed: 0,
      buff: 'turbo' as const,
      spawnedAt: s.stats.elapsed,
    };
    s.enemies.push(buoy);
    const ev = s.answer(other, 'SEND');
    expect(ev.map((e) => e.type)).toEqual(['tokenHit', 'destroyed', 'progress', 'buff']);
    expect(s.enemies).not.toContain(buoy);
    expect(s.stats.charsWrong).toBe(0);
    expect(vessel.tokenIndex).toBe(0);
    // a letter matching neither is still a miss on the locked target
    const none = s.answer('Q', 'SEND');
    expect(none[0]).toMatchObject({ type: 'miss', enemy: vessel });
  });

  it('never has more live vessels than the tier cap, even when nothing is cleared', () => {
    for (const tier of [1, 3, 10, 20, 40]) {
      for (const seed of [1, 2, 3, 4, 5]) {
        const s = new RiftSession(cfg(), rift({ seed, stormTier: tier }), mulberry32(1));
        let peak = 0;
        for (let t = 0; t < 120 && !s.over; t += 0.05) {
          s.update(0.05);
          peak = Math.max(peak, s.liveVessels);
          expect(s.liveVessels).toBeLessThanOrEqual(s.profile.maxLive);
        }
        expect(peak).toBe(s.profile.maxLive);
      }
    }
  });

  it('an empty harbour gets its next vessel within the max lull', () => {
    for (const tier of [1, 5, 15]) {
      const s = new RiftSession(cfg(), rift({ seed: 9, stormTier: tier }), mulberry32(1));
      let clearedAt = 0;
      let longest = 0;
      for (let t = 0; t < 200 && !s.over && s.progress < 100; t += 0.05) {
        const spawned = s.update(0.05).some((e) => e.type === 'spawned');
        if (spawned) longest = Math.max(longest, s.stats.elapsed - clearedAt);
        // clear everything at once, so the harbour is empty until the next vessel
        for (let l = s.locked(); l; l = s.locked()) {
          for (const tok of l.tokens.slice(l.tokenIndex)) s.answer(tok, 'SEND');
        }
        if (s.liveVessels === 0 && spawned) clearedAt = s.stats.elapsed;
      }
      expect(longest).toBeLessThanOrEqual(MAX_LULL + 0.11);
    }
  });

  it('the guardian queues for the channel instead of taking it from a calling vessel', () => {
    const s = new RiftSession(cfg({ mode: 'RECEIVE' }), rift({ mode: 'RECEIVE' }), mulberry32(1));
    s.update(2.1);
    const caller = s.transmitter()!;
    expect(caller).toBeDefined();
    s.progress = 100;
    const ev = s.update(0.05);
    expect(ev.some((e) => e.type === 'guardian')).toBe(true);
    expect(s.transmitter()).toBe(caller);
    expect(s.queue.has(s.guardian!.id)).toBe(true);
    // once the caller is copied, the guardian gets the channel
    for (const t of caller.tokens) s.answer(t, 'RECEIVE');
    s.update(0.05);
    expect(s.transmitter()).toBe(s.guardian);
  });

  it('MIXED guardian: copy the callsign, then key it back', () => {
    const s = new RiftSession(cfg({ mode: 'MIXED' }), rift({ mode: 'MIXED' }), mulberry32(1));
    s.progress = 100;
    const ev = s.update(0.05);
    const g = ev.find((e) => e.type === 'guardian');
    expect(g).toBeDefined();
    const guardian = s.guardian!;
    expect(guardian.mode).toBe('RECEIVE');
    expect(s.transmitter()).toBe(guardian);
    const out: SessionEvent[] = [];
    for (const t of guardian.tokens) out.push(...s.answer(t, 'RECEIVE'));
    expect(out.at(-1)).toEqual({ type: 'phase', enemy: guardian });
    expect(guardian.mode).toBe('SEND');
    expect(guardian.tokenIndex).toBe(0);
    for (const t of guardian.tokens) out.push(...s.answer(t, 'SEND'));
    expect(out.at(-1)).toEqual({ type: 'gameOver', reason: 'shiftCleared' });
  });

  it('a guardian lost on the rocks costs a life and returns', () => {
    const s = new RiftSession(cfg({ lives: 3 }), rift(), mulberry32(1));
    s.progress = 100;
    s.update(0.05);
    const types: string[] = [];
    for (let t = 0; t < 200 && types.filter((x) => x === 'guardian').length < 2; t += 0.1) {
      types.push(...s.update(0.1).map((e) => e.type));
    }
    expect(types).toContain('damage');
    expect(types.filter((x) => x === 'guardian')).toHaveLength(2);
  });

  it('relay buoys: quick clears grant buffs, slow ones expire harmlessly', () => {
    let seed = 1;
    let s: RiftSession;
    do s = new RiftSession(cfg(), rift({ seed: seed++ }), mulberry32(1));
    while (!s.plan.events.some((e) => e.beat === 'relay_buoy' && e.target.buff === 'turbo'));

    // Spawn timing depends on the live-vessel cap, so wait for the buoy to appear.
    const findBuoy = (x: RiftSession) =>
      x.enemies.find((e) => e.kind === 'buoy' && e.buff === 'turbo');
    for (let t = 0; t < 600 && !findBuoy(s); t += 0.05) s.update(0.05);
    const buoy = s.enemies.find((e) => e.kind === 'buoy' && e.buff === 'turbo')!;
    expect(buoy).toBeDefined();
    const lives = s.lives;
    // clear it right away (buoys sit far away, so target it directly)
    s.enemies = [buoy, ...s.enemies.filter((e) => e !== buoy).map((e) => ({ ...e, z: 0 }))];
    buoy.z = 0.9;
    const ev = s.answer(buoy.tokens[0], 'SEND');
    expect(ev).toContainEqual({ type: 'buff', buff: 'turbo', seconds: 10 });
    expect(s.buffLeft('turbo')).toBe(10);
    expect(s.lives).toBe(lives);

    // an unattended buoy expires without damage
    const s2 = new RiftSession(cfg(), rift({ seed: seed - 1 }), mulberry32(1));
    const ev2: SessionEvent[] = [];
    for (let t = 0; t < 600 && !ev2.some((e) => e.type === 'expired'); t += 0.05) {
      ev2.push(...s2.update(0.05));
    }
    expect(ev2.some((e) => e.type === 'expired' && e.enemy.kind === 'buoy')).toBe(true);
  });

  it('turbo doubles progress and calm halves vessel speed', () => {
    const s = new RiftSession(cfg(), rift(), mulberry32(1));
    s.update(2.1);
    const v = s.locked()!;
    s.buffs.set('turbo', 5);
    const before = s.progress;
    let ev: SessionEvent[] = [];
    for (const t of v.tokens) ev = s.answer(t, 'SEND');
    expect(ev.find((e) => e.type === 'progress')).toMatchObject({
      gained: (v.progress ?? 0) * 2,
    });
    expect(s.progress).toBe(before + (v.progress ?? 0) * 2);

    const a = new RiftSession(cfg(), rift(), mulberry32(1));
    const b = new RiftSession(cfg(), rift(), mulberry32(1));
    a.update(2.1);
    b.update(2.1);
    b.buffs.set('calm', 5);
    const a0 = a.enemies[0]!.z;
    const b0 = b.enemies[0]!.z;
    a.update(1);
    b.update(1);
    expect(b.enemies[0]!.z - b0).toBeCloseTo((a.enemies[0]!.z - a0) / 2, 6);
  });
});

describe('character history', () => {
  it('merges runs and caps old results', () => {
    let h = mergeHistory({}, { A: { hits: 3, misses: 1 } });
    h = mergeHistory(h, { A: { hits: 1, misses: 1 }, B: { hits: 2, misses: 0 } });
    expect(h).toEqual({ A: { hits: 4, misses: 2 }, B: { hits: 2, misses: 0 } });
    h = mergeHistory(h, { A: { hits: 100, misses: 100 } });
    expect(h.A!.hits + h.A!.misses).toBeLessThanOrEqual(HISTORY_CAP + 1);
  });

  it('round-trips through storage and ignores junk', () => {
    const data = new Map<string, string>();
    const store = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
    };
    saveHistory(store, { A: { hits: 1, misses: 2 } });
    expect(loadHistory(store)).toEqual({ A: { hits: 1, misses: 2 } });
    data.set('cold-harbour:char-history:v1', '{"A":{"hits":"x"},"B":{"hits":1,"misses":0}}');
    expect(loadHistory(store)).toEqual({ B: { hits: 1, misses: 0 } });
    data.set('cold-harbour:char-history:v1', 'nope');
    expect(loadHistory(store)).toEqual({});
  });
});

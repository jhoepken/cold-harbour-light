import type { Rng } from '../cw/drills';
import type { Token } from '../cw/morse';
import { enemySpeed, type BuffId, type Enemy, type EnemyMode } from './enemy';
import {
  extendRift,
  generateRift,
  PROGRESS_GOAL,
  type EncounterEvent,
  type RiftConfig,
  type RiftPlan,
} from './riftGenerator';
import { tierProfile, type TierProfile } from './riftTiers';
import { Session, type SessionConfig, type SessionEvent } from './session';
import { TransmitQueue } from './transmitQueue';

/** Seconds a relay buoy stays (once transmitting, for receive buoys) before drifting off. */
export const BUOY_LIFETIME = 12;
/** Clear a buoy within this many seconds (of transmitting, for receive buoys) to earn its buff. */
export const BUOY_FAST = 8;
/** A receive buoy that never got the audio channel drifts off after this long. */
export const BUOY_MAX_WAIT = 25;
/** Waiting buoys go ahead of waiting vessels when the channel is handed on. */
const BUOY_PRIORITY = 10;
/** With an empty harbour, the next planned beat arrives within this many seconds. */
export const MAX_LULL = 1.5;
export const BUFF_SECONDS: Record<BuffId, number> = { turbo: 10, calm: 10, repair: 0 };
export const MAX_LIVES = 5;
/** Shift accuracy (%) needed for a cleared shift to unlock the next tier. */
export const SHIFT_MIN_ACCURACY = 85;
const BUOY_Z = 0.22;

/**
 * Storm Shift: plays a seeded RiftPlan. Clearing targets fills progress to 100 %, which
 * summons the guardian; clearing the guardian before the shift timer ends clears the shift.
 * Receive audio goes through a single-channel TransmitQueue: waiting receive targets are on
 * standby (not targetable) until they get the channel. Relay buoys jump the queue at hand-off.
 */
export class RiftSession extends Session {
  readonly rift: RiftConfig;
  readonly plan: RiftPlan;
  readonly profile: TierProfile;
  progress = 0;
  readonly buffs = new Map<BuffId, number>();
  readonly queue = new TransmitQueue();
  private pending: EncounterEvent[];
  private guardianSpec: EncounterEvent;
  private chunk = 0;
  /**
   * Plan clock (s): advances with play, but holds while the harbour is full and jumps ahead
   * through planned pauses when the harbour is empty.
   */
  private planClock = 0;

  constructor(config: SessionConfig, rift: RiftConfig, rng: Rng) {
    super({ ...config, levelSeconds: undefined, lives: config.lives ?? MAX_LIVES }, rng);
    this.rift = rift;
    this.plan = generateRift(rift);
    this.profile = tierProfile(rift.stormTier);
    this.pending = this.plan.events.slice(0, -1);
    this.guardianSpec = this.plan.events[this.plan.events.length - 1]!;
    this.levelTimeLeft = this.plan.timeLimit;
  }

  get tier(): number {
    return this.plan.tier;
  }

  /** Cleared with at least SHIFT_MIN_ACCURACY, so the next tier unlocks. */
  get certified(): boolean {
    return this.endReason === 'shiftCleared' && this.accuracy >= SHIFT_MIN_ACCURACY;
  }

  get guardian(): Enemy | undefined {
    return this.enemies.find((e) => e.kind === 'guardian');
  }

  buffLeft(b: BuffId): number {
    return this.buffs.get(b) ?? 0;
  }

  override transmitter(): Enemy | undefined {
    const id = this.queue.current;
    return id === undefined ? undefined : this.enemies.find((e) => e.id === id);
  }

  protected override targetable(e: Enemy): boolean {
    return e.mode === 'SEND' || e.id === this.queue.current;
  }

  /** Clock the buoy's lifetime from the moment it starts transmitting (receive buoys). */
  buoyClock(e: Enemy): number | undefined {
    return e.mode === 'SEND' ? e.spawnedAt : e.txSince;
  }

  private handoffPriority = (id: number): number => {
    const e = this.enemies.find((x) => x.id === id);
    return e ? (e.kind === 'buoy' ? BUOY_PRIORITY : 0) + e.z : 0;
  };

  private markTransmitter(): void {
    const tx = this.transmitter();
    if (tx && tx.txSince === undefined) tx.txSince = this.stats.elapsed;
  }

  protected override get speedFactor(): number {
    return this.buffLeft('calm') > 0 ? 0.5 : 1;
  }

  /**
   * Relay buoys can be answered directly: a letter that is wrong for the locked target but
   * matches a buoy clears the buoy instead of counting as a miss.
   */
  override answer(
    token: Token | undefined,
    source: EnemyMode,
    target: Enemy | undefined = this.locked(),
  ): SessionEvent[] {
    if (target && token !== undefined && token !== target.tokens[target.tokenIndex]) {
      const buoy = this.enemies.find(
        (e) =>
          e.kind === 'buoy' &&
          e.mode === source &&
          this.targetable(e) &&
          e.tokens[e.tokenIndex] === token,
      );
      if (buoy) return super.answer(token, source, buoy);
    }
    return super.answer(token, source, target);
  }

  protected override tickTimer(dt: number): SessionEvent[] | undefined {
    for (const [b, left] of this.buffs) {
      if (left - dt <= 0) this.buffs.delete(b);
      else this.buffs.set(b, left - dt);
    }
    this.levelTimeLeft = Math.max(0, (this.levelTimeLeft ?? 0) - dt);
    return this.levelTimeLeft === 0 ? [this.finish('shiftFailed')] : undefined;
  }

  /** Vessels on the water that count toward the cap (buoys don't). */
  get liveVessels(): number {
    return this.enemies.filter((e) => e.kind !== 'buoy').length;
  }

  protected override spawnStep(dt: number, events: SessionEvent[]): void {
    const now = this.stats.elapsed;
    this.markTransmitter();

    for (const e of [...this.enemies]) {
      if (e.kind !== 'buoy') continue;
      const clock = this.buoyClock(e);
      const expired =
        clock !== undefined
          ? now - clock > BUOY_LIFETIME
          : now - (e.spawnedAt ?? now) > BUOY_MAX_WAIT;
      if (expired) {
        this.removeEnemy(e);
        events.push({ type: 'expired', enemy: e });
      }
    }

    if (this.progress >= PROGRESS_GOAL) {
      if (!this.guardian) {
        const g = this.spawnSpec(this.guardianSpec.target, 0.08);
        events.push({ type: 'guardian', enemy: g });
      }
      return;
    }

    this.planClock += dt;
    const next = this.pending[0];
    if (next && this.liveVessels === 0 && next.t - this.planClock > MAX_LULL) {
      this.planClock = next.t - MAX_LULL; // skip dead time
    }
    while (this.pending.length > 0 && this.pending[0]!.t <= this.planClock) {
      const ev = this.pending[0]!;
      if (ev.target.kind !== 'buoy' && this.liveVessels >= this.profile.maxLive) {
        this.planClock = ev.t; // harbour full: hold the plan here
        break;
      }
      this.pending.shift();
      events.push({ type: 'spawned', enemy: this.spawnSpec(ev.target) });
    }
    this.markTransmitter();

    // Planned beats ran out before 100 % (vessels were lost): continue the storm.
    if (this.pending.length === 0 && this.liveVessels === 0) {
      this.pending = extendRift(this.rift, this.chunk++, this.planClock + MAX_LULL);
    }
  }

  protected override removeEnemy(e: Enemy): void {
    super.removeEnemy(e);
    this.queue.remove(e.id, this.handoffPriority);
    this.markTransmitter();
  }

  protected override onTokensComplete(target: Enemy, events: SessionEvent[]): boolean {
    if (target.kind === 'guardian' && target.exchange && target.mode === 'RECEIVE') {
      target.mode = 'SEND';
      target.tokenIndex = 0;
      target.exchange = false;
      this.queue.remove(target.id, this.handoffPriority);
      this.markTransmitter();
      events.push({ type: 'phase', enemy: target });
      return true;
    }
    return false;
  }

  protected override onDestroyed(target: Enemy, events: SessionEvent[]): void {
    if (target.kind === 'guardian') {
      events.push(this.finish('shiftCleared'));
      return;
    }
    const replayed = target.replayFrom !== undefined ? 0.5 : 1;
    const gained = (target.progress ?? 0) * (this.buffLeft('turbo') > 0 ? 2 : 1) * replayed;
    this.progress = Math.min(PROGRESS_GOAL, this.progress + gained);
    events.push({ type: 'progress', progress: this.progress, gained });

    if (target.kind === 'buoy' && target.buff) {
      const quick = this.stats.elapsed - (this.buoyClock(target) ?? 0) <= BUOY_FAST;
      if (quick) {
        if (target.buff === 'repair') this.lives = Math.min(MAX_LIVES, this.lives + 1);
        else this.buffs.set(target.buff, BUFF_SECONDS[target.buff]);
        events.push({ type: 'buff', buff: target.buff, seconds: BUFF_SECONDS[target.buff] });
      }
    }
  }

  private spawnSpec(spec: EncounterEvent['target'], z = 0.05): Enemy {
    const base = enemySpeed(this.config.enemySpeed, 1, spec.tokens.length);
    const enemy: Enemy = {
      id: this.nextId++,
      text: spec.text,
      tokens: [...spec.tokens],
      tokenIndex: 0,
      mode: spec.mode,
      laneX: spec.laneX,
      z: spec.kind === 'buoy' ? BUOY_Z : z,
      speed: base * spec.speedMul * this.profile.speedMul,
      audioPlayed: false,
      pulse: this.rng() * Math.PI * 2,
      variant: spec.variant,
      kind: spec.kind,
      progress: spec.progress,
      buff: spec.buff,
      exchange: spec.exchange,
      spawnedAt: this.stats.elapsed,
    };
    this.enemies.push(enemy);
    if (enemy.mode === 'RECEIVE') this.queue.add(enemy.id);
    return enemy;
  }
}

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

/** Seconds a relay buoy stays before drifting off. */
export const BUOY_LIFETIME = 12;
/** Clear a buoy within this many seconds to earn its buff. */
export const BUOY_FAST = 8;
export const BUFF_SECONDS: Record<BuffId, number> = { turbo: 10, calm: 10, repair: 0 };
export const MAX_LIVES = 5;
const BUOY_Z = 0.22;

/**
 * Storm Shift: plays a seeded RiftPlan. Clearing targets fills progress to 100 %, which
 * summons the guardian; clearing the guardian before the shift timer ends clears the shift.
 * Receive audio goes through a single-channel TransmitQueue: waiting receive vessels are on
 * standby (not targetable) until they get the channel.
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
    return e.mode === 'SEND' || e.kind === 'buoy' || e.id === this.queue.current;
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
        (e) => e.kind === 'buoy' && e.mode === source && e.tokens[e.tokenIndex] === token,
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

  protected override spawnStep(_dt: number, events: SessionEvent[]): void {
    const now = this.stats.elapsed;

    for (const e of [...this.enemies]) {
      if (e.kind === 'buoy' && now - (e.spawnedAt ?? now) > BUOY_LIFETIME) {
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

    while (this.pending.length > 0 && this.pending[0]!.t <= now) {
      const ev = this.pending.shift()!;
      events.push({ type: 'spawned', enemy: this.spawnSpec(ev.target) });
    }

    // Planned beats ran out before 100 % (vessels were lost): continue the storm.
    const active = this.enemies.some((e) => e.kind !== 'buoy');
    if (this.pending.length === 0 && !active) {
      this.pending = extendRift(this.rift, this.chunk++, now + 1.5);
    }
  }

  protected override removeEnemy(e: Enemy): void {
    super.removeEnemy(e);
    this.queue.remove(e.id, (id) => this.enemies.find((x) => x.id === id)?.z ?? 0);
  }

  protected override onTokensComplete(target: Enemy, events: SessionEvent[]): boolean {
    if (target.kind === 'guardian' && target.exchange && target.mode === 'RECEIVE') {
      target.mode = 'SEND';
      target.tokenIndex = 0;
      target.exchange = false;
      this.queue.remove(target.id, (id) => this.enemies.find((x) => x.id === id)?.z ?? 0);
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
    const gained = (target.progress ?? 0) * (this.buffLeft('turbo') > 0 ? 2 : 1);
    this.progress = Math.min(PROGRESS_GOAL, this.progress + gained);
    events.push({ type: 'progress', progress: this.progress, gained });

    if (target.kind === 'buoy' && target.buff) {
      const quick = this.stats.elapsed - (target.spawnedAt ?? 0) <= BUOY_FAST;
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
    // Receive buoys signal by light only (no audio), so they never wait for the channel.
    if (enemy.mode === 'RECEIVE' && enemy.kind !== 'buoy') this.queue.add(enemy.id);
    return enemy;
  }
}

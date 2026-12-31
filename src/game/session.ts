import { generateTarget, type Rng, type TargetKind } from '../cw/drills';
import { nextTriplet } from '../cw/licw';
import type { Token } from '../cw/morse';
import {
  createEnemy,
  maxEnemies,
  spawnInterval,
  type BuffId,
  type Enemy,
  type EnemyMode,
} from './enemy';

export type GameMode = 'SEND' | 'RECEIVE' | 'MIXED';
/** What happens when the level timer runs out. */
export type LevelEnd = 'STOP' | 'NEXT';
export type EndReason = 'lives' | 'timeUp' | 'allGroups' | 'shiftCleared' | 'shiftFailed';

export interface SessionConfig {
  mode: GameMode;
  targetKind: TargetKind;
  minChars?: number;
  maxChars?: number;
  pool: readonly Token[];
  enemySpeed: number;
  lives?: number;
  /** Level length in seconds; 0 or undefined = no timer. */
  levelSeconds?: number;
  levelEnd?: LevelEnd;
}

export interface CharStat {
  hits: number;
  misses: number;
}

export interface RunStats {
  /** Seconds played. */
  elapsed: number;
  enemiesDestroyed: number;
  charsCorrect: number;
  charsWrong: number;
  /** SEND targets sent back to their first character after a mistake. */
  resets: number;
  damageTaken: number;
  bestCombo: number;
  levelsCleared: number;
  /** Replays of a receive call (Tab / REPLAY). */
  replays: number;
  /** Letters copied correctly after a replay (half credit). */
  halfCredits: number;
}

export type SessionEvent =
  | { type: 'spawned'; enemy: Enemy }
  /** `source`: the input channel (SEND = keyed, RECEIVE = copied). */
  /** `credit`: 1, or REPLAY_CREDIT when copied after a replay. */
  | {
      type: 'tokenHit';
      enemy: Enemy;
      token: Token;
      source: EnemyMode;
      index: number;
      credit: number;
    }
  | { type: 'destroyed'; enemy: Enemy; points: number }
  /** `given`: the wrong answer (undefined = unreadable send). */
  | {
      type: 'miss';
      enemy: Enemy;
      expected: Token;
      reset: boolean;
      given: Token | undefined;
      source: EnemyMode;
      /** Position of the expected letter in the callsign. */
      index: number;
    }
  | { type: 'damage'; enemy: Enemy }
  | { type: 'waveUp'; wave: number }
  | { type: 'levelUp'; level: number; added: Token[]; label: string }
  /** A target left without harm (e.g. an expired relay buoy). */
  | { type: 'expired'; enemy: Enemy }
  /** Guardian exchange: copied its callsign, now key it back. */
  | { type: 'phase'; enemy: Enemy }
  | { type: 'progress'; progress: number; gained: number }
  | { type: 'guardian'; enemy: Enemy }
  | { type: 'buff'; buff: BuffId; seconds: number }
  /** A receive call was replayed; `penalty` points were deducted. */
  | { type: 'replay'; enemy: Enemy; penalty: number }
  | { type: 'gameOver'; reason: EndReason };

export const MAX_COMBO = 12;
/** Score cost of one replay, multiplied by the current combo. */
export const REPLAY_PENALTY = 50;
/** Credit for a letter copied correctly after its call was replayed. */
export const REPLAY_CREDIT = 0.5;
export const KILLS_PER_WAVE = 8;
const LEVEL_START_DELAY = 1.5;

/** Pure game rules: no rendering, audio or wall-clock time. */
export class Session {
  readonly config: SessionConfig;
  score = 0;
  combo = 1;
  lives: number;
  wave = 1;
  level = 1;
  enemies: Enemy[] = [];
  charStats: Record<Token, CharStat> = {};
  pool: Token[];
  over = false;
  endReason: EndReason | undefined;
  /** Seconds left in the current level, or undefined without a timer. */
  levelTimeLeft: number | undefined;
  readonly stats: RunStats = {
    elapsed: 0,
    enemiesDestroyed: 0,
    charsCorrect: 0,
    charsWrong: 0,
    resets: 0,
    damageTaken: 0,
    bestCombo: 1,
    levelsCleared: 0,
    replays: 0,
    halfCredits: 0,
  };
  private spawnTimer = 0.2;
  protected nextId = 1;
  protected readonly rng: Rng;

  constructor(config: SessionConfig, rng: Rng) {
    this.config = config;
    this.lives = config.lives ?? 5;
    this.pool = [...config.pool];
    this.rng = rng;
    this.levelTimeLeft = config.levelSeconds ? config.levelSeconds : undefined;
  }

  get hits(): number {
    return this.stats.charsCorrect;
  }

  get misses(): number {
    return this.stats.charsWrong;
  }

  get destroyed(): number {
    return this.stats.enemiesDestroyed;
  }

  /**
   * Replay a receive call: costs REPLAY_PENALTY × combo points (never below 0), and letters
   * copied from now on get half credit.
   */
  replay(target: Enemy | undefined = this.transmitter()): SessionEvent[] {
    if (this.over || !target || target.mode !== 'RECEIVE') return [];
    const penalty = Math.min(this.score, REPLAY_PENALTY * this.combo);
    this.score -= penalty;
    this.stats.replays++;
    target.replayFrom ??= target.tokenIndex;
    return [{ type: 'replay', enemy: target, penalty }];
  }

  /** Percent; letters copied after a replay count half. */
  get accuracy(): number {
    const total = this.hits + this.misses;
    const credited = this.hits - this.stats.halfCredits * (1 - REPLAY_CREDIT);
    return total === 0 ? 100 : Math.round((credited / total) * 100);
  }

  /** Correct characters per minute of play. */
  get charsPerMinute(): number {
    return this.stats.elapsed < 1 ? 0 : Math.round((this.hits / this.stats.elapsed) * 60);
  }

  /** The closest targetable enemy (highest z) is the active target. */
  locked(): Enemy | undefined {
    let best: Enemy | undefined;
    for (const e of this.enemies) if (this.targetable(e) && (!best || e.z > best.z)) best = e;
    return best;
  }

  /** The vessel currently transmitting receive audio (at most one). */
  transmitter(): Enemy | undefined {
    const l = this.locked();
    return l?.mode === 'RECEIVE' ? l : undefined;
  }

  protected targetable(_e: Enemy): boolean {
    return true;
  }

  /** Multiplier on vessel movement (buffs). */
  protected get speedFactor(): number {
    return 1;
  }

  expected(): Token | undefined {
    const l = this.locked();
    return l ? l.tokens[l.tokenIndex] : undefined;
  }

  update(dt: number): SessionEvent[] {
    if (this.over) return [];
    const events: SessionEvent[] = [];
    this.stats.elapsed += dt;

    const timer = this.tickTimer(dt);
    if (timer) return timer;

    this.spawnStep(dt, events);

    const factor = this.speedFactor;
    for (const e of [...this.enemies]) {
      e.z += e.speed * dt * factor;
      if (e.z < 1) continue;
      this.removeEnemy(e);
      this.lives--;
      this.combo = 1;
      this.stats.damageTaken++;
      events.push({ type: 'damage', enemy: e });
      if (this.lives <= 0) {
        events.push(this.finish('lives'));
        break;
      }
    }
    return events;
  }

  /** Level/shift timer; returns events to end the update early. */
  protected tickTimer(dt: number): SessionEvent[] | undefined {
    if (this.levelTimeLeft === undefined) return undefined;
    this.levelTimeLeft = Math.max(0, this.levelTimeLeft - dt);
    return this.levelTimeLeft === 0 ? this.endLevel() : undefined;
  }

  protected spawnStep(dt: number, events: SessionEvent[]): void {
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0 && this.enemies.length < maxEnemies(this.wave)) {
      events.push({ type: 'spawned', enemy: this.spawn() });
      this.spawnTimer = spawnInterval(this.wave);
    }
  }

  protected removeEnemy(e: Enemy): void {
    this.enemies = this.enemies.filter((x) => x !== e);
  }

  /** Called when all tokens of `target` are answered; return true if it stays in play. */
  protected onTokensComplete(_target: Enemy, _events: SessionEvent[]): boolean {
    return false;
  }

  /** Extra effects after a target was cleared (progress, buffs, ...). */
  protected onDestroyed(_target: Enemy, _events: SessionEvent[]): void {}

  /**
   * Player answer for the locked enemy. `source` is the input channel; answers from the
   * wrong channel (e.g. keying at a RECEIVE target) are ignored.
   * `token === undefined` means an undecodable send, which counts as a miss.
   * A wrong SEND resets that enemy to its first character.
   */
  answer(
    token: Token | undefined,
    source: EnemyMode,
    target: Enemy | undefined = this.locked(),
  ): SessionEvent[] {
    if (this.over) return [];
    if (!target || target.mode !== source) return [];
    const expected = target.tokens[target.tokenIndex];
    if (expected === undefined) return [];

    const index = target.tokenIndex;
    if (token !== expected) {
      this.stats.charsWrong++;
      this.combo = 1;
      this.record(expected, false);
      const reset = target.mode === 'SEND' && target.tokenIndex > 0;
      if (target.mode === 'SEND') target.tokenIndex = 0;
      if (reset) this.stats.resets++;
      return [{ type: 'miss', enemy: target, expected, reset, given: token, source, index }];
    }

    const credit =
      target.replayFrom !== undefined && index >= target.replayFrom ? REPLAY_CREDIT : 1;
    this.stats.charsCorrect++;
    if (credit < 1) this.stats.halfCredits++;
    this.record(expected, true, credit);
    target.tokenIndex++;
    const events: SessionEvent[] = [
      { type: 'tokenHit', enemy: target, token: expected, source, index, credit },
    ];

    if (target.tokenIndex >= target.tokens.length && !this.onTokensComplete(target, events)) {
      const points = 100 * this.combo * target.tokens.length;
      this.score += points;
      this.combo = Math.min(MAX_COMBO, this.combo + 1);
      this.stats.bestCombo = Math.max(this.stats.bestCombo, this.combo);
      this.stats.enemiesDestroyed++;
      this.removeEnemy(target);
      events.push({ type: 'destroyed', enemy: target, points });
      this.onDestroyed(target, events);
      if (this.stats.enemiesDestroyed % KILLS_PER_WAVE === 0) {
        this.wave++;
        events.push({ type: 'waveUp', wave: this.wave });
      }
    }
    return events;
  }

  private endLevel(): SessionEvent[] {
    this.stats.levelsCleared++;
    if (this.config.levelEnd !== 'NEXT') return [this.finish('timeUp')];
    const next = nextTriplet(this.pool);
    if (!next) return [this.finish('allGroups')];

    this.pool = next.chars;
    this.level++;
    this.enemies = [];
    this.spawnTimer = LEVEL_START_DELAY;
    this.levelTimeLeft = this.config.levelSeconds;
    return [{ type: 'levelUp', level: this.level, added: next.added, label: next.group.label }];
  }

  protected finish(reason: EndReason): SessionEvent {
    this.over = true;
    this.endReason = reason;
    return { type: 'gameOver', reason };
  }

  private spawn(): Enemy {
    const target = generateTarget(this.pool, this.config.targetKind, this.rng, {
      min: this.config.minChars ?? 1,
      max: this.config.maxChars ?? 1,
    });
    let mode: EnemyMode;
    if (this.config.mode === 'MIXED') mode = this.rng() < 0.5 ? 'SEND' : 'RECEIVE';
    else mode = this.config.mode;
    const enemy = createEnemy(
      this.nextId++,
      target,
      mode,
      this.config.enemySpeed,
      this.wave,
      this.rng,
    );
    this.enemies.push(enemy);
    return enemy;
  }

  /** A correct letter with partial `credit` counts as that much hit and the rest miss. */
  protected record(token: Token, hit: boolean, credit = 1): void {
    const stat = (this.charStats[token] ??= { hits: 0, misses: 0 });
    if (hit) {
      stat.hits += credit;
      stat.misses += 1 - credit;
    } else stat.misses++;
  }
}

export interface RankedStat extends CharStat {
  token: Token;
  pct: number;
}

/** Per-character accuracy, highest error rate first. */
export function rankStats(stats: Record<Token, CharStat>): RankedStat[] {
  return Object.entries(stats)
    .map(([token, s]) => ({ token, ...s, pct: Math.round((s.hits / (s.hits + s.misses)) * 100) }))
    .sort((a, b) => a.pct - b.pct || b.misses - a.misses || a.token.localeCompare(b.token));
}

export function accuracyBand(pct: number): 'bad' | 'ok' | 'good' {
  return pct < 60 ? 'bad' : pct < 85 ? 'ok' : 'good';
}

/** `m:ss` */
export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

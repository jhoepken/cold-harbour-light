import { generateTarget, type Rng, type TargetKind } from '../cw/drills';
import { nextTriplet } from '../cw/licw';
import type { Token } from '../cw/morse';
import { createEnemy, maxEnemies, spawnInterval, type Enemy, type EnemyMode } from './enemy';

export type GameMode = 'SEND' | 'RECEIVE' | 'MIXED';
/** What happens when the level timer runs out. */
export type LevelEnd = 'STOP' | 'NEXT';
export type EndReason = 'lives' | 'timeUp' | 'allGroups';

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
}

export type SessionEvent =
  | { type: 'spawned'; enemy: Enemy }
  | { type: 'tokenHit'; enemy: Enemy; token: Token }
  | { type: 'destroyed'; enemy: Enemy; points: number }
  | { type: 'miss'; enemy: Enemy; expected: Token; reset: boolean }
  | { type: 'damage'; enemy: Enemy }
  | { type: 'waveUp'; wave: number }
  | { type: 'levelUp'; level: number; added: Token[]; label: string }
  | { type: 'gameOver'; reason: EndReason };

export const MAX_COMBO = 12;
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
  };
  private spawnTimer = 0.2;
  private nextId = 1;
  private readonly rng: Rng;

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

  get accuracy(): number {
    const total = this.hits + this.misses;
    return total === 0 ? 100 : Math.round((this.hits / total) * 100);
  }

  /** Correct characters per minute of play. */
  get charsPerMinute(): number {
    return this.stats.elapsed < 1 ? 0 : Math.round((this.hits / this.stats.elapsed) * 60);
  }

  /** The closest enemy (highest z) is the active target. */
  locked(): Enemy | undefined {
    let best: Enemy | undefined;
    for (const e of this.enemies) if (!best || e.z > best.z) best = e;
    return best;
  }

  expected(): Token | undefined {
    const l = this.locked();
    return l ? l.tokens[l.tokenIndex] : undefined;
  }

  update(dt: number): SessionEvent[] {
    if (this.over) return [];
    const events: SessionEvent[] = [];
    this.stats.elapsed += dt;

    if (this.levelTimeLeft !== undefined) {
      this.levelTimeLeft = Math.max(0, this.levelTimeLeft - dt);
      if (this.levelTimeLeft === 0) return this.endLevel();
    }

    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0 && this.enemies.length < maxEnemies(this.wave)) {
      events.push({ type: 'spawned', enemy: this.spawn() });
      this.spawnTimer = spawnInterval(this.wave);
    }

    for (const e of [...this.enemies]) {
      e.z += e.speed * dt;
      if (e.z < 1) continue;
      this.enemies = this.enemies.filter((x) => x !== e);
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

  /**
   * Player answer for the locked enemy. `source` is the input channel; answers from the
   * wrong channel (e.g. keying at a RECEIVE target) are ignored.
   * `token === undefined` means an undecodable send, which counts as a miss.
   * A wrong SEND resets that enemy to its first character.
   */
  answer(token: Token | undefined, source: EnemyMode): SessionEvent[] {
    if (this.over) return [];
    const target = this.locked();
    if (!target || target.mode !== source) return [];
    const expected = target.tokens[target.tokenIndex];
    if (expected === undefined) return [];

    if (token !== expected) {
      this.stats.charsWrong++;
      this.combo = 1;
      this.record(expected, false);
      const reset = target.mode === 'SEND' && target.tokenIndex > 0;
      if (target.mode === 'SEND') target.tokenIndex = 0;
      if (reset) this.stats.resets++;
      return [{ type: 'miss', enemy: target, expected, reset }];
    }

    this.stats.charsCorrect++;
    this.record(expected, true);
    target.tokenIndex++;
    const events: SessionEvent[] = [{ type: 'tokenHit', enemy: target, token: expected }];

    if (target.tokenIndex >= target.tokens.length) {
      const points = 100 * this.combo * target.tokens.length;
      this.score += points;
      this.combo = Math.min(MAX_COMBO, this.combo + 1);
      this.stats.bestCombo = Math.max(this.stats.bestCombo, this.combo);
      this.stats.enemiesDestroyed++;
      this.enemies = this.enemies.filter((e) => e !== target);
      events.push({ type: 'destroyed', enemy: target, points });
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

  private finish(reason: EndReason): SessionEvent {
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

  private record(token: Token, hit: boolean): void {
    const stat = (this.charStats[token] ??= { hits: 0, misses: 0 });
    if (hit) stat.hits++;
    else stat.misses++;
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

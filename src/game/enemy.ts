import type { Rng } from '../cw/drills';
import type { Token } from '../cw/morse';

export type EnemyMode = 'SEND' | 'RECEIVE';

export interface Enemy {
  id: number;
  text: string;
  tokens: Token[];
  tokenIndex: number;
  mode: EnemyMode;
  /** Horizontal lane in [-0.65, 0.65]. */
  laneX: number;
  /** Depth: 0 = horizon, 1 = reaches the player. */
  z: number;
  /** Depth units per second. */
  speed: number;
  audioPlayed: boolean;
  pulse: number;
  variant: 0 | 1 | 2;
  /** Storm Shift extras; absent for normal watch vessels. */
  kind?: EnemyKind;
  /** Shift progress (percent points) awarded when cleared. */
  progress?: number;
  /** Relay-buoy buff granted when cleared quickly. */
  buff?: BuffId;
  /** Guardian receive→send exchange: after copying, key the callsign back. */
  exchange?: boolean;
  /** Session time (s) the target appeared. */
  spawnedAt?: number;
  /** Session time (s) the target got the receive-audio channel. */
  txSince?: number;
  /** First letter position at which the call was replayed (later letters get half credit). */
  replayFrom?: number;
}

export type EnemyKind = 'vessel' | 'buoy' | 'guardian';
export type BuffId = 'turbo' | 'calm' | 'repair';

export function enemySpeed(speedSetting: number, wave: number, tokenCount: number): number {
  return (0.042 + speedSetting * 0.016 + (wave - 1) * 0.008) / (1 + (tokenCount - 1) * 0.25);
}

export function maxEnemies(wave: number): number {
  return Math.min(5, 2 + Math.floor(wave / 2));
}

export function spawnInterval(wave: number): number {
  return Math.max(1.8, 3.6 - wave * 0.15);
}

export function createEnemy(
  id: number,
  target: { text: string; tokens: Token[] },
  mode: EnemyMode,
  speedSetting: number,
  wave: number,
  rng: Rng,
): Enemy {
  return {
    id,
    text: target.text,
    tokens: target.tokens,
    tokenIndex: 0,
    mode,
    laneX: rng() * 1.3 - 0.65,
    z: 0.05,
    speed: enemySpeed(speedSetting, wave, target.tokens.length),
    audioPlayed: false,
    pulse: rng() * Math.PI * 2,
    variant: Math.floor(rng() * 3) as 0 | 1 | 2,
  };
}

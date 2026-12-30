import type { Enemy } from './enemy';

export interface Projected {
  x: number;
  y: number;
  scale: number;
}

/** Sea horizon as a fraction of the viewport height. */
export const HORIZON = 0.34;
/** Vessels start at this height and reach the rocks at ROCKS_Y. */
export const START_Y = 0.36;
export const ROCKS_Y = 0.78;

export function horizonY(h: number): number {
  return h * HORIZON;
}

/** Where a vessel enters from (left or right edge) and where it is heading. */
export function lane(laneX: number): { startX: number; targetX: number } {
  return {
    startX: laneX < 0 ? 0.12 : 0.88,
    targetX: 0.5 + laneX * 0.3,
  };
}

const easeOut = (t: number) => 1 - (1 - t) * (1 - t);

/**
 * Harbour projection in CSS pixels. Vessels steam in from a side and drift down the
 * viewport toward the rocks as `z` (urgency) grows from 0 to 1.
 */
export function project(enemy: Pick<Enemy, 'z' | 'laneX'>, w: number, h: number): Projected {
  const z = Math.min(1, Math.max(0, enemy.z));
  const { startX, targetX } = lane(enemy.laneX);
  const xFrac = startX + (targetX - startX) * easeOut(Math.min(1, z * 2.2));
  return {
    x: xFrac * w,
    y: (START_Y + z * (ROCKS_Y - START_Y)) * h,
    scale: 0.65 + z * 0.65,
  };
}

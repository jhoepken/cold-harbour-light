import type { Enemy } from './enemy';

export interface Projected {
  x: number;
  y: number;
  scale: number;
}

export function horizonY(h: number): number {
  return h * 0.24;
}

/** Pseudo-3D corridor projection in CSS pixels. */
export function project(enemy: Pick<Enemy, 'z' | 'laneX'>, w: number, h: number): Projected {
  const top = horizonY(h);
  const playerY = h * 0.78;
  const depth = Math.pow(enemy.z, 1.35);
  return {
    x: w * 0.5 + enemy.laneX * (w * 0.48) * depth,
    y: top + (playerY - top) * depth,
    scale: 0.28 + depth * 1.15,
  };
}

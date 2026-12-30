import type { Rng } from '../cw/drills';
import type { Enemy } from './enemy';

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
  size: number;
  life: number;
}

/** Radio clearance beam from the watchroom to a vessel. */
export interface Beam {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  life: number;
}

/** A cleared vessel steaming away (purely visual). */
export interface Departure {
  enemy: Enemy;
  x: number;
  y: number;
  scale: number;
  dir: -1 | 1;
  alpha: number;
}

export class Fx {
  particles: Particle[] = [];
  beams: Beam[] = [];
  departures: Departure[] = [];
  shake = 0;

  constructor(private readonly rng: Rng = Math.random) {}

  burst(x: number, y: number, color: string, count: number, lift = 30): void {
    for (let i = 0; i < count; i++) {
      const ang = this.rng() * Math.PI * 2;
      const spd = 40 + this.rng() * 160;
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - lift,
        color,
        size: 2 + this.rng() * 2.5,
        life: 0.45 + this.rng() * 0.35,
      });
    }
  }

  beam(x1: number, y1: number, x2: number, y2: number, color: string): void {
    this.beams.push({ x1, y1, x2, y2, color, life: 1 });
  }

  depart(enemy: Enemy, x: number, y: number, scale: number, viewWidth: number): void {
    this.departures.push({ enemy, x, y, scale, dir: x < viewWidth / 2 ? -1 : 1, alpha: 1 });
  }

  addShake(seconds: number): void {
    this.shake = Math.max(this.shake, seconds);
  }

  update(dt: number): void {
    this.shake = Math.max(0, this.shake - dt);
    for (const b of this.beams) b.life -= dt * 3.2;
    this.beams = this.beams.filter((b) => b.life > 0);
    for (const p of this.particles) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 90 * dt;
      p.life -= dt;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
    for (const d of this.departures) {
      d.y -= dt * 60;
      d.x += d.dir * dt * 120;
      d.scale *= 1 - dt * 0.25;
      d.alpha -= dt * 0.85;
    }
    this.departures = this.departures.filter((d) => d.alpha > 0);
  }

  clear(): void {
    this.particles = [];
    this.beams = [];
    this.departures = [];
    this.shake = 0;
  }
}

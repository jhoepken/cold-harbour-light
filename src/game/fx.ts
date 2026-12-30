import type { Rng } from '../cw/drills';

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
  size: number;
  life: number;
}

export interface Laser {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  life: number;
}

export class Fx {
  particles: Particle[] = [];
  lasers: Laser[] = [];
  shake = 0;

  constructor(private readonly rng: Rng = Math.random) {}

  burst(x: number, y: number, color: string, count: number): void {
    for (let i = 0; i < count; i++) {
      const ang = this.rng() * Math.PI * 2;
      const spd = 80 + this.rng() * 260;
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        color,
        size: 2 + this.rng() * 4,
        life: 0.45 + this.rng() * 0.35,
      });
    }
  }

  laser(x1: number, y1: number, x2: number, y2: number, color: string): void {
    this.lasers.push({ x1, y1, x2, y2, color, life: 1 });
  }

  addShake(seconds: number): void {
    this.shake = Math.max(this.shake, seconds);
  }

  update(dt: number): void {
    this.shake = Math.max(0, this.shake - dt);
    for (const l of this.lasers) l.life -= dt * 5.5;
    this.lasers = this.lasers.filter((l) => l.life > 0);
    for (const p of this.particles) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
  }

  clear(): void {
    this.particles = [];
    this.lasers = [];
    this.shake = 0;
  }
}

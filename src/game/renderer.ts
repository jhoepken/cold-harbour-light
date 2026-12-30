import type { Enemy } from './enemy';
import type { Laser, Particle } from './fx';

export interface RenderView {
  playing: boolean;
  enemies: readonly Enemy[];
  lockedId: number | undefined;
  lasers: readonly Laser[];
  particles: readonly Particle[];
  shake: number;
  showHints: boolean;
  gridSpeed: number;
}

/**
 * Rendering backend. Canvas 2D today; a PixiJS implementation can be added
 * behind the same interface without touching game or CW code.
 */
export interface Renderer {
  resize(cssWidth: number, cssHeight: number, dpr: number): void;
  render(view: RenderView, now: number): void;
}

import type { Timings } from '../cw/timing';
import type { Weather } from './weather';
import type { Enemy } from './enemy';
import type { Beam, Departure, Particle } from './fx';

export interface RenderView {
  /** A watch is in progress (vessels move and are drawn). */
  playing: boolean;
  enemies: readonly Enemy[];
  lockedId: number | undefined;
  /** Vessel whose mast lamp is currently keyed by CW playback (receive). */
  lampOnId: number | undefined;
  beams: readonly Beam[];
  particles: readonly Particle[];
  departures: readonly Departure[];
  shake: number;
  showHints: boolean;
  /** Vessel holding the receive audio channel; other receive vessels are on standby. */
  transmitterId: number | undefined;
  /** Sea/sky preset. */
  weather: Weather;
  /** Session clock in seconds (buoy lifetimes and lamp signalling). */
  time: number;
  /** CW timings for visual Morse (receive buoys flash their letter). */
  timings: Timings;
}

/**
 * Rendering backend. Canvas 2D today; a PixiJS implementation can be added
 * behind the same interface without touching game or CW code.
 */
export interface Renderer {
  resize(cssWidth: number, cssHeight: number, dpr: number): void;
  render(view: RenderView, now: number, dt: number): void;
}

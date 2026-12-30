/**
 * Storm Tier scaling. Your own WPM and character settings are kept; tiers scale pressure
 * and complexity instead (vessel speed, squall size, callsign length, guardian length,
 * beat spacing and the shift timer). Callsign length is set by the tier: single characters
 * at tier 1, about three by tier 5, slowly longer after that.
 *
 * Possible expansion: let the tier also drive the character set (BC1 → BC2) and narrow the
 * Farnsworth gap from wide spacing toward effective WPM = character WPM.
 */
export interface TierProfile {
  tier: number;
  /** Multiplier on vessel approach speed. */
  speedMul: number;
  /** Largest number of vessels in a fog squall. */
  squallMax: number;
  /** Most vessels on the water at once (buoys excluded); further beats wait for room. */
  maxLive: number;
  /** Callsign length range for regular vessels. */
  callsignMin: number;
  callsignMax: number;
  /** Callsign length range for fog-squall vessels (one shorter). */
  squallMinLen: number;
  squallMaxLen: number;
  /** Guardian callsign length. */
  guardianLen: number;
  /** Multiplier on the pauses between beats (smaller = denser). */
  gapScale: number;
  /** Multiplier on the shift timer (smaller = less time). */
  timeScale: number;
}

export const MAX_TIER = 99;

export function clampTier(tier: number): number {
  return Math.min(MAX_TIER, Math.max(1, Math.floor(Number.isFinite(tier) ? tier : 1)));
}

/** Regular callsign length [min, max] per tier: 1 → 1–2 → 2 → 2–3 → 3, then slow growth. */
export function callsignRange(tier: number): [number, number] {
  const t = clampTier(tier);
  const ramp: Record<number, [number, number]> = { 1: [1, 1], 2: [1, 2], 3: [2, 2], 4: [2, 3] };
  if (ramp[t]) return ramp[t];
  if (t < 10) return [3, 3];
  if (t < 15) return [3, 4];
  return [3, 5];
}

/** Live-vessel cap: 2 at tiers 1–2, then 3. Difficulty grows through other means. */
export const MAX_LIVE_CAP = 3;
export function maxLive(tier: number): number {
  return clampTier(tier) <= 2 ? 2 : MAX_LIVE_CAP;
}

export function tierProfile(tier: number): TierProfile {
  const t = clampTier(tier);
  const [callsignMin, callsignMax] = callsignRange(t);
  return {
    tier: t,
    speedMul: 1 + (t - 1) * 0.05,
    squallMax: Math.min(5, 3 + Math.floor((t - 1) / 5)),
    maxLive: maxLive(t),
    callsignMin,
    callsignMax,
    squallMinLen: Math.max(1, callsignMin - 1),
    squallMaxLen: Math.max(1, callsignMax - 1),
    guardianLen: Math.min(10, 4 + Math.floor((t - 1) / 3)),
    gapScale: Math.max(0.55, 1 - (t - 1) * 0.03),
    timeScale: Math.max(0.7, 1 - (t - 1) * 0.015),
  };
}

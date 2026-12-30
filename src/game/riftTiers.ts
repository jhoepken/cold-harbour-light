/**
 * Storm Tier scaling. Your own WPM and character settings are kept; tiers scale pressure
 * and complexity instead (vessel speed, squall size, callsign length, guardian length,
 * beat spacing and the shift timer).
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
  /** Extra characters allowed on top of your max callsign length. */
  extraLen: number;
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

export function tierProfile(tier: number): TierProfile {
  const t = clampTier(tier);
  return {
    tier: t,
    speedMul: 1 + (t - 1) * 0.05,
    squallMax: Math.min(5, 3 + Math.floor((t - 1) / 5)),
    extraLen: Math.min(3, Math.floor((t - 1) / 5)),
    guardianLen: Math.min(10, 4 + Math.floor((t - 1) / 3)),
    gapScale: Math.max(0.55, 1 - (t - 1) * 0.03),
    timeScale: Math.max(0.7, 1 - (t - 1) * 0.015),
  };
}

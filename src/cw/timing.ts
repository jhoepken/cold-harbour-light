export interface Timings {
  dit: number;
  dah: number;
  elementGap: number;
  charGap: number;
  wordGap: number;
}

/**
 * PARIS timings in milliseconds with ARRL Farnsworth spacing.
 * `effWpm` is clamped to `charWpm`.
 */
export function parisTimings(charWpm: number, effWpm: number = charWpm): Timings {
  const c = charWpm;
  const s = Math.min(effWpm, charWpm);
  const dit = 1200 / c;
  const ta = (60 * c - 37.2 * s) / (c * s);
  return {
    dit,
    dah: dit * 3,
    elementGap: dit,
    charGap: Math.max(dit * 3, ((3 * ta) / 19) * 1000),
    wordGap: Math.max(dit * 7, ((7 * ta) / 19) * 1000),
  };
}

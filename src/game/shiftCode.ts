import { mulberry32, type TargetKind } from '../cw/drills';
import { ALL_CHARS, LICW_GROUPS } from '../cw/licw';
import type { Token } from '../cw/morse';
import { clampTier, MAX_TIER } from './riftTiers';
import type { GameMode } from './session';

/**
 * 90s-style level codes for Storm Shifts. A code stores everything the generator needs to
 * rebuild a shift exactly: seed, tier, mode, callsign format, character set and the
 * weak-character focus. Crockford base32, grouped in fours, with a checksum.
 */
export interface ShiftCodeData {
  seed: number;
  tier: number;
  mode: GameMode;
  targetKind: TargetKind;
  /** Active characters (subset of ALL_CHARS). */
  chars: Token[];
  /** Up to three weak characters with their pick weight (1..4). */
  focus: FocusChar[];
}

export interface FocusChar {
  token: Token;
  weight: number;
}

const VERSION = 0;
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const MODES: readonly GameMode[] = ['SEND', 'RECEIVE', 'MIXED'];
const KINDS: readonly TargetKind[] = ['RANDOM', 'WORD'];
/** Focus weights are stored in 4 steps. */
export const FOCUS_WEIGHTS = [1.75, 2.5, 3.25, 4] as const;
export const MAX_FOCUS = 3;
const CHECK_BITS = 10;
/** Version + seed are stored plainly; everything after is scrambled with a seed-derived stream. */
const PLAIN_BITS = 2 + 32;

/** XOR bits from PLAIN_BITS on with a stream derived from the seed (self-inverse). */
function scramble(bits: number[], seed: number): void {
  const rng = mulberry32(seed ^ 0x5bd1e995);
  for (let i = PLAIN_BITS; i < bits.length; i++) bits[i]! ^= rng() < 0.5 ? 1 : 0;
}

class BitWriter {
  bits: number[] = [];
  write(value: number, width: number): void {
    for (let i = width - 1; i >= 0; i--) this.bits.push(Math.floor(value / 2 ** i) % 2);
  }
}

class BitReader {
  private pos = 0;
  constructor(private readonly bits: number[]) {}
  read(width: number): number {
    if (this.pos + width > this.bits.length) throw new Error('code too short');
    let v = 0;
    for (let i = 0; i < width; i++) v = v * 2 + this.bits[this.pos++]!;
    return v;
  }
  get remaining(): number {
    return this.bits.length - this.pos;
  }
}

function checksum(bits: readonly number[]): number {
  // Polynomial rolling hash folded to CHECK_BITS; catches single typos and swaps.
  let h = 0x2f1;
  for (const b of bits) h = (Math.imul(h, 31) + b + 7) >>> 0;
  h = (h ^ (h >>> 13)) >>> 0;
  return h % 2 ** CHECK_BITS;
}

/** Number of leading LICW groups whose union is exactly `chars`, or 0. */
function licwPrefix(chars: readonly Token[]): number {
  const set = new Set(chars);
  let union = 0;
  for (let n = 1; n <= LICW_GROUPS.length; n++) {
    union += LICW_GROUPS[n - 1]!.chars.length;
    if (
      union === set.size &&
      LICW_GROUPS.slice(0, n).every((g) => g.chars.every((c) => set.has(c)))
    ) {
      return n;
    }
  }
  return 0;
}

/** Strongest weight bucket not above `w`. */
export function quantizeFocus(w: number): number {
  let best = 0;
  FOCUS_WEIGHTS.forEach((f, i) => {
    if (w >= f) best = i;
  });
  return best;
}

export function encodeShiftCode(data: ShiftCodeData): string {
  const w = new BitWriter();
  w.write(VERSION, 2);
  w.write(data.seed >>> 0, 32);
  w.write(clampTier(data.tier) - 1, 7);
  w.write(Math.max(0, MODES.indexOf(data.mode)), 2);
  w.write(Math.max(0, KINDS.indexOf(data.targetKind)), 1);

  const prefix = licwPrefix(data.chars);
  if (prefix > 0) {
    w.write(1, 1);
    w.write(prefix - 1, 4);
  } else {
    w.write(0, 1);
    const set = new Set(data.chars);
    for (const c of ALL_CHARS) w.write(set.has(c) ? 1 : 0, 1);
  }

  const focus = data.focus.filter((f) => ALL_CHARS.includes(f.token)).slice(0, MAX_FOCUS);
  w.write(focus.length, 2);
  for (const f of focus) {
    w.write(ALL_CHARS.indexOf(f.token), 6);
    w.write(quantizeFocus(f.weight), 2);
  }

  w.write(checksum(w.bits), CHECK_BITS);
  while (w.bits.length % 5 !== 0) w.bits.push(0);
  scramble(w.bits, data.seed >>> 0);

  let out = '';
  for (let i = 0; i < w.bits.length; i += 5) {
    let v = 0;
    for (let j = 0; j < 5; j++) v = v * 2 + w.bits[i + j]!;
    out += ALPHABET[v];
  }
  return out.match(/.{1,4}/g)!.join('-');
}

/** Normalize user input: case, separators and look-alike letters (O→0, I/L→1). */
export function normalizeCode(input: string): string {
  return input
    .toUpperCase()
    .replace(/[\s\-_.]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1')
    .replace(/U/g, 'V');
}

/** Decode a code; returns undefined for anything invalid (typo, wrong checksum, junk). */
export function decodeShiftCode(input: string): ShiftCodeData | undefined {
  const clean = normalizeCode(input);
  if (clean.length < 10) return undefined;
  const bits: number[] = [];
  for (const ch of clean) {
    const v = ALPHABET.indexOf(ch);
    if (v < 0) return undefined;
    for (let j = 4; j >= 0; j--) bits.push(Math.floor(v / 2 ** j) % 2);
  }
  try {
    const r = new BitReader(bits);
    if (r.read(2) !== VERSION) return undefined;
    const seed = r.read(32) >>> 0;
    scramble(bits, seed);
    const tier = r.read(7) + 1;
    const mode = MODES[r.read(2)];
    const targetKind = KINDS[r.read(1)];
    if (!mode || !targetKind || tier > MAX_TIER) return undefined;

    let chars: Token[];
    if (r.read(1) === 1) {
      const n = r.read(4) + 1;
      if (n > LICW_GROUPS.length) return undefined;
      chars = LICW_GROUPS.slice(0, n).flatMap((g) => g.chars);
    } else {
      chars = ALL_CHARS.filter(() => r.read(1) === 1);
    }
    if (chars.length === 0) return undefined;

    const focus: FocusChar[] = [];
    const count = r.read(2);
    if (count > MAX_FOCUS) return undefined;
    for (let i = 0; i < count; i++) {
      const token = ALL_CHARS[r.read(6)];
      const weight = FOCUS_WEIGHTS[r.read(2)]!;
      if (!token) return undefined;
      focus.push({ token, weight });
    }

    const payloadLen = bits.length - r.remaining;
    const check = r.read(CHECK_BITS);
    if (check !== checksum(bits.slice(0, payloadLen))) return undefined;
    if (r.remaining >= 5 || bits.slice(bits.length - r.remaining).some((b) => b !== 0)) {
      return undefined; // only zero padding may follow
    }
    return { seed, tier, mode, targetKind, chars, focus };
  } catch {
    return undefined;
  }
}

/**
 * The (at most three) weakest active characters, for weak-point biasing that fits in a code.
 * Only characters noticeably weaker than average (weight ≥ the lowest step) qualify.
 */
export function focusFromWeights(
  weights: Readonly<Record<Token, number>>,
  chars: readonly Token[],
): FocusChar[] {
  return chars
    .map((token) => ({ token, weight: weights[token] ?? 1 }))
    .filter((f) => f.weight >= FOCUS_WEIGHTS[0])
    .sort((a, b) => b.weight - a.weight || ALL_CHARS.indexOf(a.token) - ALL_CHARS.indexOf(b.token))
    .slice(0, MAX_FOCUS)
    .map((f) => ({ token: f.token, weight: FOCUS_WEIGHTS[quantizeFocus(f.weight)]! }));
}

/** Generator weights from a focus list (everything else weighs 1). */
export function weightsFromFocus(focus: readonly FocusChar[]): Record<Token, number> {
  return Object.fromEntries(focus.map((f) => [f.token, f.weight]));
}

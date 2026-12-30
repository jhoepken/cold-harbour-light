import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/cw/drills';
import { ALL_CHARS, PRESETS } from '../src/cw/licw';
import { generateRift } from '../src/game/riftGenerator';
import {
  decodeShiftCode,
  encodeShiftCode,
  focusFromWeights,
  FOCUS_WEIGHTS,
  normalizeCode,
  weightsFromFocus,
  type ShiftCodeData,
} from '../src/game/shiftCode';

const sample = (over: Partial<ShiftCodeData> = {}): ShiftCodeData => ({
  seed: 3852970037,
  tier: 7,
  mode: 'MIXED',
  targetKind: 'RANDOM',
  chars: [...PRESETS.BC1.chars],
  focus: [
    { token: 'R', weight: 4 },
    { token: 'H', weight: 2.5 },
  ],
  ...over,
});

function randomData(rng: () => number): ShiftCodeData {
  const prefix = rng() < 0.5;
  const chars = prefix
    ? [...PRESETS.BC1_BC2.chars]
    : ALL_CHARS.filter(() => rng() < 0.4)
        .concat(['E'])
        .filter((c, i, a) => a.indexOf(c) === i);
  const ordered = ALL_CHARS.filter((c) => chars.includes(c));
  const n = Math.floor(rng() * 4);
  const focus = ordered.slice(0, n).map((token, i) => ({ token, weight: FOCUS_WEIGHTS[i % 4]! }));
  return {
    seed: Math.floor(rng() * 2 ** 32) >>> 0,
    tier: 1 + Math.floor(rng() * 99),
    mode: (['SEND', 'RECEIVE', 'MIXED'] as const)[Math.floor(rng() * 3)]!,
    targetKind: rng() < 0.5 ? 'RANDOM' : 'WORD',
    chars: ordered,
    focus,
  };
}

describe('shift codes', () => {
  it('look like 90s passwords and stay short for LICW sets', () => {
    const code = encodeShiftCode(sample());
    expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{1,4})+$/);
    expect(code.replace(/-/g, '').length).toBeLessThanOrEqual(17);
  });

  it('round-trips exactly', () => {
    const rng = mulberry32(11);
    for (let i = 0; i < 500; i++) {
      const d = randomData(rng);
      expect(decodeShiftCode(encodeShiftCode(d))).toEqual(d);
    }
  });

  it('accepts sloppy input: lowercase, spaces, look-alike letters', () => {
    const code = encodeShiftCode(sample());
    const sloppy = code.toLowerCase().replace(/-/g, ' ').replace(/0/g, 'o').replace(/1/g, 'l');
    expect(decodeShiftCode(sloppy)).toEqual(sample());
    expect(normalizeCode(' ab-c_d.e ')).toBe('ABCDE');
  });

  it('rejects typos, swaps and junk', () => {
    const rng = mulberry32(3);
    let caught = 0;
    let total = 0;
    for (let i = 0; i < 200; i++) {
      const clean = encodeShiftCode(randomData(rng)).replace(/-/g, '');
      const pos = Math.floor(rng() * clean.length);
      const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
      const other = alphabet[(alphabet.indexOf(clean[pos]!) + 1 + Math.floor(rng() * 31)) % 32]!;
      total++;
      if (decodeShiftCode(clean.slice(0, pos) + other + clean.slice(pos + 1)) === undefined)
        caught++;
    }
    expect(caught / total).toBeGreaterThan(0.97);
    for (const junk of ['', 'HELLO', '!!!!-????', '0000-0000-0000-0000', 'ZZZZ-ZZZZ-ZZZZ-ZZZZ-Z']) {
      expect(decodeShiftCode(junk)).toBeUndefined();
    }
  });

  it('different tiers or seeds of a run get different codes', () => {
    const codes = new Set<string>();
    for (let tier = 1; tier <= 20; tier++) codes.add(encodeShiftCode(sample({ tier })));
    for (let seed = 1; seed <= 20; seed++) codes.add(encodeShiftCode(sample({ seed })));
    expect(codes.size).toBe(40);
  });

  it('a decoded code rebuilds exactly the same shift', () => {
    const d = sample();
    const cfg = (x: ShiftCodeData) => ({
      seed: x.seed,
      stormTier: x.tier,
      enabledChars: x.chars,
      weakCharWeights: weightsFromFocus(x.focus),
      charWpm: 15,
      effWpm: 10,
      mode: x.mode,
      targetKind: x.targetKind,
    });
    const back = decodeShiftCode(encodeShiftCode(d))!;
    expect(generateRift(cfg(back))).toEqual(generateRift(cfg(d)));
  });
});

describe('weak-character focus', () => {
  it('keeps the three weakest active characters, quantized', () => {
    const focus = focusFromWeights({ R: 3.9, E: 1.1, A: 2.6, T: 1.8, Q: 4 }, ['R', 'E', 'A', 'T']);
    expect(focus).toEqual([
      { token: 'R', weight: 3.25 },
      { token: 'A', weight: 2.5 },
      { token: 'T', weight: 1.75 },
    ]);
    expect(focusFromWeights({ E: 1.2 }, ['E'])).toEqual([]);
    expect(weightsFromFocus(focus)).toEqual({ R: 3.25, A: 2.5, T: 1.75 });
  });
});

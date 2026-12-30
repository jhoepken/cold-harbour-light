import { describe, expect, it } from 'vitest';
import { generateTarget, mulberry32, normalizeRange, pick, wordsForPool } from '../src/cw/drills';
import { ALL_CHARS, COMMON_WORDS, LICW_GROUPS, PRESETS } from '../src/cw/licw';
import { MORSE_MAP } from '../src/cw/morse';

describe('licw', () => {
  it('every character has a Morse code and appears once', () => {
    for (const c of ALL_CHARS) expect(MORSE_MAP[c]).toBeDefined();
    expect(new Set(ALL_CHARS).size).toBe(ALL_CHARS.length);
  });

  it('presets follow the BC1/BC2 progression', () => {
    expect(PRESETS.BC1_G1.chars).toEqual(['R', 'E', 'A']);
    expect(PRESETS.BC1.chars).toHaveLength(18);
    expect(PRESETS.BC1_BC2.chars).toHaveLength(27);
    expect(PRESETS.ALL.chars).toEqual(ALL_CHARS);
    expect(LICW_GROUPS[0]!.chars).toEqual(['R', 'E', 'A']);
  });

  it('word list has no duplicates and only encodable characters', () => {
    expect(new Set(COMMON_WORDS).size).toBe(COMMON_WORDS.length);
    for (const w of COMMON_WORDS) for (const ch of w) expect(MORSE_MAP[ch]).toBeDefined();
  });
});

describe('drills', () => {
  const rng = () => mulberry32(42);

  it('mulberry32 is deterministic and in [0,1)', () => {
    const a = mulberry32(1);
    const b = mulberry32(1);
    for (let i = 0; i < 100; i++) {
      const x = a();
      expect(x).toBe(b());
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
  });

  it('pick throws on empty lists', () => {
    expect(() => pick([], rng())).toThrow();
  });

  it('RANDOM with 1..1 picks one pool token (prosigns allowed)', () => {
    const r = rng();
    for (let i = 0; i < 50; i++) {
      const t = generateTarget(['R', 'E', 'AR'], 'RANDOM', r, { min: 1, max: 1 });
      expect(t.tokens).toHaveLength(1);
      expect(['R', 'E', 'AR']).toContain(t.text);
    }
  });

  it('RANDOM covers every length in min..max, skipping prosigns in groups', () => {
    const r = rng();
    const seen = new Set<number>();
    for (let i = 0; i < 300; i++) {
      const t = generateTarget(['E', 'T', 'AR'], 'RANDOM', r, { min: 2, max: 5 });
      seen.add(t.tokens.length);
      expect(t.tokens.every((x) => x === 'E' || x === 'T')).toBe(true);
    }
    expect([...seen].sort()).toEqual([2, 3, 4, 5]);
  });

  it('RANDOM groups fall back to prosigns if that is all there is', () => {
    const t = generateTarget(['AR'], 'RANDOM', rng(), { min: 3, max: 3 });
    expect(t.tokens).toEqual(['AR', 'AR', 'AR']);
  });

  it('normalizeRange clamps and orders the range', () => {
    expect(normalizeRange({ min: 0, max: 99 })).toEqual({ min: 1, max: 10 });
    expect(normalizeRange({ min: 6, max: 2 })).toEqual({ min: 6, max: 6 });
    expect(normalizeRange({ min: NaN, max: 3.4 })).toEqual({ min: 1, max: 3 });
  });

  it('defaults to a single character', () => {
    expect(generateTarget(['E'], 'RANDOM', rng()).tokens).toEqual(['E']);
  });

  it('WORD only uses enabled characters and respects the length range', () => {
    const pool = ['R', 'E', 'A', 'T', 'I', 'N', 'S', 'G', 'P', 'D', 'H'];
    const valid = wordsForPool(pool);
    expect(valid).toContain('RAT');
    expect(valid).not.toContain('YOU');
    const r = rng();
    for (let i = 0; i < 50; i++) {
      const t = generateTarget(pool, 'WORD', r, { min: 2, max: 3 });
      expect(valid).toContain(t.text);
      expect(t.text.length).toBeGreaterThanOrEqual(2);
      expect(t.text.length).toBeLessThanOrEqual(3);
    }
  });

  it('WORD falls back to random groups in range when no word fits', () => {
    const r = rng();
    for (let i = 0; i < 20; i++) {
      const t = generateTarget(['Q', 'Z'], 'WORD', r, { min: 4, max: 6 });
      expect(t.tokens.length).toBeGreaterThanOrEqual(4);
      expect(t.tokens.length).toBeLessThanOrEqual(6);
    }
    // words exist for the pool, but none this long
    expect(generateTarget(['R', 'A', 'T'], 'WORD', r, { min: 7, max: 7 }).tokens).toHaveLength(7);
  });

  it('empty pool yields E', () => {
    expect(generateTarget([], 'RANDOM', rng())).toEqual({ text: 'E', tokens: ['E'] });
  });
});

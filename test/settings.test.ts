import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SETTINGS,
  loadSettings,
  normalizeCallSign,
  normalizeSettings,
  saveSettings,
  STORAGE_KEY,
  type KeyValueStore,
} from '../src/settings/settings';

function memStore(): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
}

describe('settings', () => {
  it('fills defaults', () => {
    expect(normalizeSettings(undefined)).toEqual(DEFAULT_SETTINGS);
  });

  it('clamps values and keeps effWpm <= charWpm', () => {
    const s = normalizeSettings({
      charWpm: 12,
      effWpm: 30,
      toneHz: 5000,
      volume: -1,
      gapDits: 9,
      enemySpeed: 0,
    });
    expect(s.charWpm).toBe(12);
    expect(s.effWpm).toBe(12);
    expect(s.toneHz).toBe(1000);
    expect(s.volume).toBe(0);
    expect(s.gapDits).toBe(5);
    expect(s.enemySpeed).toBe(1);
  });

  it('rejects invalid enums and unknown characters', () => {
    const s = normalizeSettings({ mode: 'X', iambicMode: 'C', activeChars: ['A', '#', 'A', 3] });
    expect(s.mode).toBe('SEND');
    expect(s.iambicMode).toBe('B');
    expect(s.activeChars).toEqual(['A']);
    expect(normalizeSettings({ activeChars: [] }).activeChars).toEqual(['E']);
  });

  it('keeps minChars <= maxChars and migrates legacy target formats', () => {
    expect(normalizeSettings({ minChars: 4, maxChars: 2 })).toMatchObject({
      minChars: 4,
      maxChars: 4,
    });
    expect(normalizeSettings({ minChars: 0, maxChars: 50 })).toMatchObject({
      minChars: 1,
      maxChars: 10,
    });
    expect(normalizeSettings({ targetKind: 'SINGLE' })).toMatchObject({
      targetKind: 'RANDOM',
      minChars: 1,
      maxChars: 1,
    });
    expect(normalizeSettings({ targetKind: 'GROUP' })).toMatchObject({
      targetKind: 'RANDOM',
      minChars: 2,
      maxChars: 3,
    });
    expect(normalizeSettings({ targetKind: 'WORD', minChars: 3, maxChars: 4 })).toMatchObject({
      targetKind: 'WORD',
      minChars: 3,
      maxChars: 4,
    });
  });

  it('validates level timer settings', () => {
    expect(normalizeSettings({}).levelSeconds).toBe(0);
    expect(normalizeSettings({ levelSeconds: 9999, levelEnd: 'STOP' })).toMatchObject({
      levelSeconds: 600,
      levelEnd: 'STOP',
    });
    expect(normalizeSettings({ levelSeconds: 100, levelEnd: 'X' })).toMatchObject({
      levelSeconds: 105,
      levelEnd: 'NEXT',
    });
  });

  it('defaults di-dah hints to off and ignores the legacy showHints key', () => {
    expect(normalizeSettings({}).showMorseHints).toBe(false);
    expect(normalizeSettings({ showHints: true }).showMorseHints).toBe(false);
    expect(normalizeSettings({ showMorseHints: true }).showMorseHints).toBe(true);
  });

  it('normalizes the call sign', () => {
    expect(normalizeSettings({}).callSign).toBe('');
    expect(normalizeSettings({ callSign: ' dl1abc/p ' }).callSign).toBe('DL1ABC/P');
    expect(normalizeCallSign('w1-aw#')).toBe('W1AW');
    expect(normalizeCallSign('ABCDEFGHIJKLMNOP')).toBe('ABCDEFGHIJKL');
    expect(normalizeCallSign(42)).toBe('');
  });

  it('validates game type and storm tiers', () => {
    expect(normalizeSettings({})).toMatchObject({ gameType: 'WATCH', riftTier: 1, riftBest: 1 });
    expect(normalizeSettings({ gameType: 'SHIFT', riftTier: 7, riftBest: 5 })).toMatchObject({
      gameType: 'SHIFT',
      riftTier: 5,
      riftBest: 5,
    });
    expect(normalizeSettings({ gameType: 'X', riftTier: -3, riftBest: 1e9 })).toMatchObject({
      gameType: 'WATCH',
      riftTier: 1,
      riftBest: 99,
    });
  });

  it('familiarity voice defaults to on', () => {
    expect(normalizeSettings({}).familiarityVoice).toBe(true);
    expect(normalizeSettings({ familiarityVoice: false }).familiarityVoice).toBe(false);
    expect(normalizeSettings({ familiarityVoice: 'no' }).familiarityVoice).toBe(true);
  });

  it('round-trips through storage and survives corrupt data', () => {
    const store = memStore();
    const s = { ...DEFAULT_SETTINGS, mode: 'MIXED' as const, activeChars: ['K', 'M'] };
    saveSettings(store, s);
    expect(loadSettings(store)).toEqual(s);
    store.data.set(STORAGE_KEY, '{oops');
    expect(loadSettings(store)).toEqual(DEFAULT_SETTINGS);
    expect(loadSettings(undefined)).toEqual(DEFAULT_SETTINGS);
  });

  it('save ignores storage errors', () => {
    const store: KeyValueStore = {
      getItem: () => null,
      setItem: () => {
        throw new Error('quota');
      },
    };
    expect(() => saveSettings(store, DEFAULT_SETTINGS)).not.toThrow();
  });
});

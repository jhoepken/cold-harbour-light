import { MAX_TARGET_LEN, MIN_TARGET_LEN, normalizeRange, type TargetKind } from '../cw/drills';
import type { IambicMode } from '../cw/keyer';
import { ALL_CHARS, DEFAULT_ACTIVE_CHARS } from '../cw/licw';
import type { Token } from '../cw/morse';
import { clampTier } from '../game/riftTiers';
import type { GameMode, LevelEnd } from '../game/session';

export interface Settings {
  mode: GameMode;
  targetKind: TargetKind;
  /** Characters per enemy (inclusive range, 1..10). */
  minChars: number;
  maxChars: number;
  charWpm: number;
  effWpm: number;
  toneHz: number;
  volume: number;
  sfxMuted: boolean;
  showMorseHints: boolean;
  reversePaddle: boolean;
  iambicMode: IambicMode;
  gapDits: number;
  enemySpeed: number;
  /** Level length in seconds; 0 = no timer. */
  levelSeconds: number;
  levelEnd: LevelEnd;
  ditKey: string;
  dahKey: string;
  activeChars: Token[];
  /** Operator call sign shown in the HUD and debrief; empty if unset. */
  callSign: string;
  /** Free watch or Storm Shift (procedural rift mode). */
  gameType: GameType;
  /** Storm tier selected for the next shift. */
  riftTier: number;
  /** Highest storm tier unlocked so far. */
  riftBest: number;
  /** Familiarity lesson speaks each letter before sending it. */
  familiarityVoice: boolean;
}

export type GameType = 'WATCH' | 'SHIFT';

export const DEFAULT_SETTINGS: Readonly<Settings> = {
  mode: 'SEND',
  targetKind: 'RANDOM',
  minChars: 1,
  maxChars: 1,
  charWpm: 15,
  effWpm: 10,
  toneHz: 650,
  volume: 0.7,
  sfxMuted: false,
  showMorseHints: false,
  reversePaddle: false,
  iambicMode: 'B',
  gapDits: 2.8,
  enemySpeed: 2,
  levelSeconds: 0,
  levelEnd: 'NEXT',
  ditKey: 'KeyZ',
  dahKey: 'KeyX',
  activeChars: [...DEFAULT_ACTIVE_CHARS],
  callSign: '',
  gameType: 'WATCH',
  riftTier: 1,
  riftBest: 1,
  familiarityVoice: true,
};

export const MAX_LEVEL_SECONDS = 600;

export const STORAGE_KEY = 'cw-of-the-dead:settings:v1';

const clamp = (v: unknown, min: number, max: number, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;

const oneOf = <T extends string>(v: unknown, options: readonly T[], fallback: T): T =>
  options.includes(v as T) ? (v as T) : fallback;

const bool = (v: unknown, fallback: boolean): boolean => (typeof v === 'boolean' ? v : fallback);
const str = (v: unknown, fallback: string): string =>
  typeof v === 'string' && v.length > 0 ? v : fallback;

export const MAX_CALLSIGN_LEN = 12;

/** Upper-case; keep only letters, digits and '/'; at most 12 characters. */
export function normalizeCallSign(v: unknown): string {
  if (typeof v !== 'string') return '';
  return v
    .toUpperCase()
    .replace(/[^A-Z0-9/]/g, '')
    .slice(0, MAX_CALLSIGN_LEN);
}

function normalizeTiers(tier: unknown, best: unknown): { riftTier: number; riftBest: number } {
  const riftBest = clampTier(typeof best === 'number' ? best : 1);
  return { riftBest, riftTier: Math.min(riftBest, clampTier(typeof tier === 'number' ? tier : 1)) };
}

/** Validate and fill in any partial/untrusted settings object. */
export function normalizeSettings(input: unknown): Settings {
  const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const d = DEFAULT_SETTINGS;
  const charWpm = Math.round(clamp(raw.charWpm, 5, 40, d.charWpm));
  const effWpm = Math.min(charWpm, Math.round(clamp(raw.effWpm, 5, 40, d.effWpm)));
  const known = new Set(ALL_CHARS);
  const chars = Array.isArray(raw.activeChars)
    ? [
        ...new Set(
          raw.activeChars.filter((c): c is string => typeof c === 'string' && known.has(c)),
        ),
      ]
    : [...d.activeChars];

  // Migrate the pre-range formats: SINGLE = 1..1, GROUP = 2..3.
  const legacy = raw.targetKind === 'SINGLE' ? 1 : raw.targetKind === 'GROUP' ? 2 : undefined;
  const legacyMax = raw.targetKind === 'GROUP' ? 3 : legacy;
  const range = normalizeRange({
    min: clamp(raw.minChars, MIN_TARGET_LEN, MAX_TARGET_LEN, legacy ?? d.minChars),
    max: clamp(raw.maxChars, MIN_TARGET_LEN, MAX_TARGET_LEN, legacyMax ?? d.maxChars),
  });

  return {
    mode: oneOf(raw.mode, ['SEND', 'RECEIVE', 'MIXED'] as const, d.mode),
    targetKind: oneOf(raw.targetKind, ['RANDOM', 'WORD'] as const, d.targetKind),
    minChars: range.min,
    maxChars: range.max,
    charWpm,
    effWpm,
    toneHz: Math.round(clamp(raw.toneHz, 400, 1000, d.toneHz)),
    volume: clamp(raw.volume, 0, 1, d.volume),
    sfxMuted: bool(raw.sfxMuted, d.sfxMuted),
    showMorseHints: bool(raw.showMorseHints, d.showMorseHints),
    reversePaddle: bool(raw.reversePaddle, d.reversePaddle),
    iambicMode: oneOf(raw.iambicMode, ['A', 'B'] as const, d.iambicMode),
    gapDits: clamp(raw.gapDits, 1.8, 5, d.gapDits),
    enemySpeed: Math.round(clamp(raw.enemySpeed, 1, 5, d.enemySpeed)),
    levelSeconds:
      Math.round(clamp(raw.levelSeconds, 0, MAX_LEVEL_SECONDS, d.levelSeconds) / 15) * 15,
    levelEnd: oneOf(raw.levelEnd, ['STOP', 'NEXT'] as const, d.levelEnd),
    ditKey: str(raw.ditKey, d.ditKey),
    dahKey: str(raw.dahKey, d.dahKey),
    activeChars: chars.length > 0 ? chars : ['E'],
    callSign: normalizeCallSign(raw.callSign),
    gameType: oneOf(raw.gameType, ['WATCH', 'SHIFT'] as const, d.gameType),
    ...normalizeTiers(raw.riftTier, raw.riftBest),
    familiarityVoice: bool(raw.familiarityVoice, d.familiarityVoice),
  };
}

export type KeyValueStore = Pick<Storage, 'getItem' | 'setItem'>;

export function loadSettings(store: KeyValueStore | undefined): Settings {
  try {
    const json = store?.getItem(STORAGE_KEY);
    return normalizeSettings(json ? JSON.parse(json) : {});
  } catch {
    return normalizeSettings({});
  }
}

export function saveSettings(store: KeyValueStore | undefined, s: Settings): void {
  try {
    store?.setItem(STORAGE_KEY, JSON.stringify(s));
  } catch {
    // storage may be unavailable (private mode); settings stay in memory
  }
}

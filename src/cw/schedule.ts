import { MORSE_MAP, type Token } from './morse';
import type { Timings } from './timing';

export interface ToneSegment {
  on: number;
  off: number;
}

export interface ToneSchedule {
  segments: ToneSegment[];
  totalMs: number;
}

/** Tokens to tone on/off offsets (ms). A `' '` token is a word gap. */
export function tokensToToneSchedule(tokens: readonly Token[], t: Timings): ToneSchedule {
  const segments: ToneSegment[] = [];
  let cursor = 0;
  let pendingGap = 0;

  for (const token of tokens) {
    if (token === ' ') {
      if (segments.length > 0) pendingGap = t.wordGap;
      continue;
    }
    const code = MORSE_MAP[token];
    if (!code) continue;
    cursor += pendingGap;
    for (let i = 0; i < code.length; i++) {
      const dur = code[i] === '.' ? t.dit : t.dah;
      segments.push({ on: cursor, off: cursor + dur });
      cursor += dur;
      if (i < code.length - 1) cursor += t.elementGap;
    }
    pendingGap = t.charGap;
  }
  return { segments, totalMs: cursor };
}

/**
 * Whether a schedule that repeats forever (with `repeatGapMs` of silence between repeats)
 * is keyed at `tMs`. Used for visual Morse, e.g. a beacon light flashing its letter.
 */
export function isKeyedAt(schedule: ToneSchedule, tMs: number, repeatGapMs: number): boolean {
  const period = schedule.totalMs + repeatGapMs;
  if (tMs < 0 || period <= 0 || schedule.segments.length === 0) return false;
  const t = tMs % period;
  return schedule.segments.some((s) => t >= s.on && t < s.off);
}

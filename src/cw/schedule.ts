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
 * Earliest start (seconds, audio clock) for a new transmission: after the usual lead-in, and
 * at least `minGapS` (a word gap) after the previous transmission ended.
 */
export function earliestStart(
  nowS: number,
  leadInS: number,
  lastEndS: number | undefined,
  minGapS: number,
): number {
  const soonest = nowS + leadInS;
  return lastEndS === undefined ? soonest : Math.max(soonest, lastEndS + minGapS);
}

/**
 * When a stopped transmission counts as having ended (seconds, audio clock). One cancelled
 * before it started (still waiting out the gap) never sounded, so the previous end stands;
 * otherwise it ended now, or at its scheduled end if that already passed.
 */
export function transmissionEnd(
  nowS: number,
  startS: number,
  scheduledEndS: number,
  previousEndS: number | undefined,
): number | undefined {
  if (nowS < startS) return previousEndS;
  return Math.min(nowS, scheduledEndS);
}

/** Offset (ms) at which each token of a transmission finishes sounding. */
export function tokenEndsMs(tokens: readonly Token[], t: Timings): number[] {
  return tokens.map((_, i) => tokensToToneSchedule(tokens.slice(0, i + 1), t).totalMs);
}

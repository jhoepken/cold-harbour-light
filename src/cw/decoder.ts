import type { Scheduler, TaskHandle } from './clock';
import { MORSE_MAP, REVERSE_MORSE, type Element, type Token } from './morse';

export type AppendResult =
  | { kind: 'match'; token: Token }
  | { kind: 'pending' }
  /** Element keyed after a match in the same burst (no pause yet); dropped. */
  | { kind: 'ignored' };

/** Codes that are the beginning of a longer code (e.g. `.-` for A is the start of R `.-.`). */
const PREFIXES: ReadonlySet<string> = new Set(
  Object.values(MORSE_MAP).flatMap((code) =>
    Array.from({ length: code.length - 1 }, (_, i) => code.slice(0, i + 1)),
  ),
);

/**
 * True if `code` cannot be extended into another character, so a match can be accepted
 * without waiting for the letter gap.
 */
export function isTerminalCode(code: string): boolean {
  return !PREFIXES.has(code);
}

export interface CommitResult {
  code: string;
  decoded: Token | undefined;
}

export interface SendBufferOptions {
  scheduler: Scheduler;
  /** Silence (ms) after the keyer goes idle before the buffer is committed. */
  gapMs: () => number;
  onCommit: (result: CommitResult) => void;
  onChange?: (code: string) => void;
}

/** Collects keyed elements and turns them into tokens. */
export class SendBuffer {
  private code = '';
  private timer: TaskHandle | undefined;
  /** Set after a match until the keyer pauses: drops overrun elements. */
  private swallow = false;
  private readonly opts: SendBufferOptions;

  constructor(opts: SendBufferOptions) {
    this.opts = opts;
  }

  get value(): string {
    return this.code;
  }

  get preview(): Token | undefined {
    return REVERSE_MORSE[this.code];
  }

  /**
   * Add an element. If it completes `expected` and no longer character starts with the same
   * code, the buffer clears and a match is returned immediately. Ambiguous codes (A `.-` could
   * still become R `.-.`) wait for the letter gap and are judged on commit, so keying R when
   * A is expected is an error.
   * Elements that follow a match before the keyer pauses (e.g. a paddle held a little too
   * long) are ignored, so they cannot leak into the next character.
   */
  append(el: Element, expected?: Token): AppendResult {
    if (this.swallow) return { kind: 'ignored' };
    this.opts.scheduler.cancel(this.timer);
    this.code += el;
    if (expected !== undefined && MORSE_MAP[expected] === this.code && isTerminalCode(this.code)) {
      this.code = '';
      this.swallow = true;
      this.opts.onChange?.(this.code);
      return { kind: 'match', token: expected };
    }
    this.opts.onChange?.(this.code);
    return { kind: 'pending' };
  }

  /** The keyer went silent: start the letter-gap countdown. */
  idle(): void {
    this.swallow = false;
    this.opts.scheduler.cancel(this.timer);
    if (!this.code) return;
    this.timer = this.opts.scheduler.schedule(this.opts.gapMs(), () => this.commit());
  }

  /** The keyer started again: hold the commit. */
  activity(): void {
    this.opts.scheduler.cancel(this.timer);
  }

  commit(): void {
    this.opts.scheduler.cancel(this.timer);
    if (!this.code) return;
    const code = this.code;
    this.code = '';
    this.opts.onChange?.(this.code);
    this.opts.onCommit({ code, decoded: REVERSE_MORSE[code] });
  }

  clear(): void {
    this.opts.scheduler.cancel(this.timer);
    this.swallow = false;
    this.code = '';
    this.opts.onChange?.(this.code);
  }
}

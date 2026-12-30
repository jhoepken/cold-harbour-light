import type { Scheduler, TaskHandle } from './clock';
import type { Element } from './morse';
import type { Timings } from './timing';

export type Paddle = 'dit' | 'dah';
export type IambicMode = 'A' | 'B';

export type KeyerEvent =
  | { type: 'toneOn'; t: number }
  | { type: 'toneOff'; t: number }
  | { type: 'element'; el: Element; t: number }
  | { type: 'idle'; t: number };

export interface KeyerOptions {
  mode: IambicMode;
  reverse: boolean;
  timings: () => Timings;
  scheduler: Scheduler;
  emit: (e: KeyerEvent) => void;
}

const opposite = (el: Element): Element => (el === '.' ? '-' : '.');
const paddleEl = (p: Paddle): Element => (p === 'dit' ? '.' : '-');

/**
 * Curtis-style iambic keyer.
 *
 * Mode A: when both paddles are released, the current element completes and keying stops.
 * Mode B: if the paddles were squeezed at any point during the element, one extra
 * opposite element is sent after release.
 * Both modes have dit/dah memory: tapping the opposite paddle during an element queues it.
 */
export class IambicKeyer {
  mode: IambicMode;
  reverse: boolean;
  private readonly opts: KeyerOptions;
  private ditHeld = false;
  private dahHeld = false;
  private busy = false;
  private current: Element | null = null;
  private last: Element | null = null;
  private memory: Element | null = null;
  private squeezed = false;
  private task: TaskHandle | undefined;

  constructor(opts: KeyerOptions) {
    this.opts = opts;
    this.mode = opts.mode;
    this.reverse = opts.reverse;
  }

  get sending(): boolean {
    return this.busy;
  }

  isHeld(p: Paddle): boolean {
    return p === 'dit' ? this.ditHeld : this.dahHeld;
  }

  private logical(p: Paddle): Paddle {
    if (!this.reverse) return p;
    return p === 'dit' ? 'dah' : 'dit';
  }

  /** Physical paddle press. Returns the logical paddle (after reversal). */
  press(physical: Paddle): Paddle {
    const p = this.logical(physical);
    if (this.isHeld(p)) return p;
    if (p === 'dit') this.ditHeld = true;
    else this.dahHeld = true;

    if (!this.busy) {
      this.startElement(paddleEl(p));
      return p;
    }
    const el = paddleEl(p);
    if (this.current !== null && el !== this.current) this.memory = el;
    else if (this.current === null && this.last !== null && el !== this.last) this.memory = el;
    if (this.ditHeld && this.dahHeld) this.squeezed = true;
    return p;
  }

  release(physical: Paddle): Paddle {
    const p = this.logical(physical);
    if (p === 'dit') this.ditHeld = false;
    else this.dahHeld = false;
    return p;
  }

  /**
   * Drop queued follow-up elements (paddle memory and the Mode B squeeze element).
   * Used when a character has been accepted, so a trailing element cannot leak into
   * the next one. Paddles that are still held keep keying.
   */
  cancelPending(): void {
    this.memory = null;
    this.squeezed = false;
  }

  /** Stop immediately and forget all state. */
  reset(): void {
    this.opts.scheduler.cancel(this.task);
    if (this.current !== null) this.opts.emit({ type: 'toneOff', t: this.opts.scheduler.now() });
    this.ditHeld = this.dahHeld = this.busy = this.squeezed = false;
    this.current = this.last = this.memory = null;
  }

  private startElement(el: Element): void {
    const { scheduler, emit } = this.opts;
    const t = this.opts.timings();
    this.busy = true;
    this.current = el;
    this.last = el;
    this.squeezed = this.ditHeld && this.dahHeld;
    const now = scheduler.now();
    emit({ type: 'toneOn', t: now });
    emit({ type: 'element', el, t: now });
    this.task = scheduler.schedule(el === '.' ? t.dit : t.dah, () => this.endElement(t));
  }

  private endElement(t: Timings): void {
    const { scheduler, emit } = this.opts;
    emit({ type: 'toneOff', t: scheduler.now() });
    this.current = null;
    this.task = scheduler.schedule(t.elementGap, () => this.decideNext());
  }

  private decideNext(): void {
    const last = this.last ?? '.';
    let next: Element | null = null;
    if (this.memory) {
      next = this.memory;
    } else if (this.ditHeld && this.dahHeld) {
      next = opposite(last);
    } else if (this.ditHeld) {
      next = '.';
    } else if (this.dahHeld) {
      next = '-';
    } else if (this.mode === 'B' && this.squeezed) {
      next = opposite(last);
    }
    this.memory = null;
    this.squeezed = false;

    if (next) {
      this.startElement(next);
    } else {
      this.busy = false;
      this.opts.emit({ type: 'idle', t: this.opts.scheduler.now() });
    }
  }
}

export interface StraightKeyOptions {
  timings: () => Timings;
  scheduler: Scheduler;
  emit: (e: KeyerEvent) => void;
  /** Presses at least this many dits long count as a dah. */
  dahThresholdDits?: number;
}

export class StraightKey {
  private down = false;
  private start = 0;
  private readonly opts: StraightKeyOptions;

  constructor(opts: StraightKeyOptions) {
    this.opts = opts;
  }

  get held(): boolean {
    return this.down;
  }

  press(): void {
    if (this.down) return;
    this.down = true;
    this.start = this.opts.scheduler.now();
    this.opts.emit({ type: 'toneOn', t: this.start });
  }

  release(): void {
    if (!this.down) return;
    this.down = false;
    const now = this.opts.scheduler.now();
    const threshold = (this.opts.dahThresholdDits ?? 2) * this.opts.timings().dit;
    this.opts.emit({ type: 'toneOff', t: now });
    this.opts.emit({ type: 'element', el: now - this.start < threshold ? '.' : '-', t: now });
    this.opts.emit({ type: 'idle', t: now });
  }
}

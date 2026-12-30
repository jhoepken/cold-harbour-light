import type { Paddle } from '../cw/keyer';
import { keyToToken, type Token } from '../cw/morse';

export interface KeyboardHandlers {
  isPlaying(): boolean;
  bindings(): { dit: string; dah: string };
  /** True when the locked target wants typed (receive) input. */
  receiveActive(): boolean;
  paddle(p: Paddle, down: boolean): void;
  straight(down: boolean): void;
  clearBuffer(): void;
  replay(): void;
  typed(token: Token | undefined): void;
  escape(): void;
  releaseAll(): void;
}

/** The subset of KeyboardEvent used here (keeps the module testable without a DOM). */
export type KeyEventLike = Pick<
  KeyboardEvent,
  | 'code'
  | 'key'
  | 'repeat'
  | 'ctrlKey'
  | 'metaKey'
  | 'altKey'
  | 'preventDefault'
  | 'getModifierState'
>;

const DIT_ALIASES = ['ArrowLeft', 'BracketLeft'];
const DAH_ALIASES = ['ArrowRight', 'BracketRight'];

/**
 * Many USB paddle adapters (e.g. VBand) send left/right Ctrl. Browsers, notably Chrome on
 * macOS, report both sides through one modifier flag, so releasing one side while the other
 * is held may produce no keyup, or one labelled with the wrong side. The modifier flag on
 * every key event is the reliable signal.
 */
const MODIFIER_OF: Record<string, string> = {
  ControlLeft: 'Control',
  ControlRight: 'Control',
  ShiftLeft: 'Shift',
  ShiftRight: 'Shift',
  AltLeft: 'Alt',
  AltRight: 'Alt',
  MetaLeft: 'Meta',
  MetaRight: 'Meta',
};

function paddleFor(code: string, b: { dit: string; dah: string }): Paddle | undefined {
  if (code === b.dit || DIT_ALIASES.includes(code)) return 'dit';
  if (code === b.dah || DAH_ALIASES.includes(code)) return 'dah';
  return undefined;
}

export function attachKeyboard(h: KeyboardHandlers, target: EventTarget = window): () => void {
  /** Paddles currently held via the keyboard, with the key code that pressed them. */
  const held = new Map<Paddle, string>();

  const pressPaddle = (p: Paddle, code: string) => {
    if (held.has(p)) return;
    held.set(p, code);
    h.paddle(p, true);
  };

  const releasePaddle = (p: Paddle) => {
    if (!held.delete(p)) return;
    h.paddle(p, false);
  };

  /** Release modifier-bound paddles whose modifier is no longer down. */
  const syncModifiers = (e: KeyEventLike) => {
    for (const [p, code] of [...held]) {
      const mod = MODIFIER_OF[code];
      if (mod && !e.getModifierState(mod)) releasePaddle(p);
    }
  };

  const down = (ev: Event) => {
    const e = ev as KeyboardEvent;
    syncModifiers(e);
    if (e.code === 'Escape') {
      h.escape();
      return;
    }
    if (!h.isPlaying()) return;
    const paddle = paddleFor(e.code, h.bindings());
    // Keep bound keys away from browser shortcuts / scrolling, including auto-repeat.
    if (paddle || e.code === 'Space' || e.code === 'Tab') e.preventDefault();
    if (e.repeat) return;

    if (e.code === 'Tab') {
      h.replay();
      return;
    }
    if (h.receiveActive()) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key.length === 1) {
        e.preventDefault();
        h.typed(keyToToken(e.key));
      }
      return;
    }
    if (paddle) pressPaddle(paddle, e.code);
    else if (e.code === 'Space') h.straight(true);
    else if (e.code === 'Backspace') {
      e.preventDefault();
      h.clearBuffer();
    }
  };

  const up = (ev: Event) => {
    const e = ev as KeyboardEvent;
    const paddle = paddleFor(e.code, h.bindings());
    if (paddle) releasePaddle(paddle);
    else if (e.code === 'Space') h.straight(false);
    syncModifiers(e);
  };

  const blur = () => {
    held.clear();
    h.releaseAll();
  };

  target.addEventListener('keydown', down);
  target.addEventListener('keyup', up);
  target.addEventListener('blur', blur);
  return () => {
    target.removeEventListener('keydown', down);
    target.removeEventListener('keyup', up);
    target.removeEventListener('blur', blur);
  };
}

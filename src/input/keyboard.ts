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

const DIT_ALIASES = ['ArrowLeft', 'BracketLeft'];
const DAH_ALIASES = ['ArrowRight', 'BracketRight'];

function paddleFor(code: string, b: { dit: string; dah: string }): Paddle | undefined {
  if (code === b.dit || DIT_ALIASES.includes(code)) return 'dit';
  if (code === b.dah || DAH_ALIASES.includes(code)) return 'dah';
  return undefined;
}

export function attachKeyboard(h: KeyboardHandlers): () => void {
  const down = (e: KeyboardEvent) => {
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
    if (paddle) h.paddle(paddle, true);
    else if (e.code === 'Space') h.straight(true);
    else if (e.code === 'Backspace') {
      e.preventDefault();
      h.clearBuffer();
    }
  };

  const up = (e: KeyboardEvent) => {
    const paddle = paddleFor(e.code, h.bindings());
    if (paddle) h.paddle(paddle, false);
    else if (e.code === 'Space') h.straight(false);
  };

  const blur = () => h.releaseAll();

  window.addEventListener('keydown', down);
  window.addEventListener('keyup', up);
  window.addEventListener('blur', blur);
  return () => {
    window.removeEventListener('keydown', down);
    window.removeEventListener('keyup', up);
    window.removeEventListener('blur', blur);
  };
}

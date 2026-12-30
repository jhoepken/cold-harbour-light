import type { Paddle } from '../cw/keyer';

/** On-screen / touch paddles. */
export function attachPaddleButtons(
  buttons: Record<Paddle, HTMLElement>,
  paddle: (p: Paddle, down: boolean) => void,
): void {
  for (const p of ['dit', 'dah'] as const) {
    const btn = buttons[p];
    btn.style.touchAction = 'none';
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      btn.setPointerCapture(e.pointerId);
      paddle(p, true);
    });
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      btn.addEventListener(ev, () => paddle(p, false));
    }
  }
}

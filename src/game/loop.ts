export interface LoopHandle {
  stop(): void;
}

/** requestAnimationFrame driver with dt (seconds) clamped to 50 ms. */
export function startLoop(frame: (dt: number, now: number) => void): LoopHandle {
  let last: number | undefined;
  let id = 0;
  const tick = (now: number) => {
    const dt = Math.min(0.05, last === undefined ? 0 : (now - last) / 1000);
    last = now;
    frame(dt, now);
    id = requestAnimationFrame(tick);
  };
  id = requestAnimationFrame(tick);
  return { stop: () => cancelAnimationFrame(id) };
}

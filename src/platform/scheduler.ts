import type { Scheduler } from '../cw/clock';

export const realScheduler: Scheduler = {
  now: () => performance.now(),
  schedule: (delayMs, fn) => window.setTimeout(fn, delayMs),
  cancel: (handle) => {
    if (handle !== undefined) window.clearTimeout(handle);
  },
};

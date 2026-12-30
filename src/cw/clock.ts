export type TaskHandle = number;

export interface Scheduler {
  now(): number;
  schedule(delayMs: number, fn: () => void): TaskHandle;
  cancel(handle: TaskHandle | undefined): void;
}

interface Task {
  id: number;
  at: number;
  fn: () => void;
}

/** Deterministic scheduler for tests. */
export class FakeClock implements Scheduler {
  private t = 0;
  private nextId = 1;
  private tasks: Task[] = [];

  now(): number {
    return this.t;
  }

  schedule(delayMs: number, fn: () => void): TaskHandle {
    const id = this.nextId++;
    this.tasks.push({ id, at: this.t + Math.max(0, delayMs), fn });
    return id;
  }

  cancel(handle: TaskHandle | undefined): void {
    this.tasks = this.tasks.filter((task) => task.id !== handle);
  }

  /** Advance time, running due tasks in time order (FIFO for ties). */
  advance(ms: number): void {
    const target = this.t + ms;
    for (;;) {
      let next: Task | undefined;
      for (const task of this.tasks) {
        if (
          task.at <= target &&
          (!next || task.at < next.at || (task.at === next.at && task.id < next.id))
        ) {
          next = task;
        }
      }
      if (!next) break;
      this.tasks = this.tasks.filter((task) => task !== next);
      this.t = next.at;
      next.fn();
    }
    this.t = target;
  }

  /** Advance to an absolute time. */
  advanceTo(t: number): void {
    this.advance(t - this.t);
  }
}

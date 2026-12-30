/**
 * Single-channel transmit queue: visuals may overlap, receive CW audio must not.
 * Exactly one target holds the channel at a time. It keeps it (no pre-emption) until it is
 * removed (cleared, lost or expired); then the channel hands off to the waiting target with
 * the highest priority, FIFO on ties.
 */
export class TransmitQueue {
  private active: number | undefined;
  private waiting: number[] = [];

  get current(): number | undefined {
    return this.active;
  }

  get size(): number {
    return (this.active === undefined ? 0 : 1) + this.waiting.length;
  }

  has(id: number): boolean {
    return this.active === id || this.waiting.includes(id);
  }

  add(id: number): void {
    if (this.has(id)) return;
    if (this.active === undefined) this.active = id;
    else this.waiting.push(id);
  }

  /**
   * Remove a target. If it held the channel, hand off to the next one.
   * `priority` ranks waiting ids (higher first); without it the order is FIFO.
   */
  remove(id: number, priority?: (id: number) => number): void {
    if (this.active !== id) {
      this.waiting = this.waiting.filter((w) => w !== id);
      return;
    }
    this.active = undefined;
    if (this.waiting.length === 0) return;
    let best = 0;
    if (priority) {
      for (let i = 1; i < this.waiting.length; i++) {
        if (priority(this.waiting[i]!) > priority(this.waiting[best]!)) best = i;
      }
    }
    this.active = this.waiting[best];
    this.waiting.splice(best, 1);
  }

  clear(): void {
    this.active = undefined;
    this.waiting = [];
  }
}

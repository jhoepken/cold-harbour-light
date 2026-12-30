import { describe, expect, it } from 'vitest';
import { FakeClock } from '../src/cw/clock';
import { IambicKeyer, StraightKey, type IambicMode, type KeyerEvent } from '../src/cw/keyer';
import { parisTimings } from '../src/cw/timing';

// 20 WPM: dit 60, dah 180, element gap 60
const T = parisTimings(20);

function setup(mode: IambicMode = 'B', reverse = false) {
  const clock = new FakeClock();
  const events: KeyerEvent[] = [];
  const keyer = new IambicKeyer({
    mode,
    reverse,
    timings: () => T,
    scheduler: clock,
    emit: (e) => events.push(e),
  });
  const elements = () =>
    events
      .filter((e) => e.type === 'element')
      .map((e) => (e as { el: string }).el)
      .join('');
  const idle = () => events.some((e) => e.type === 'idle');
  return { clock, keyer, events, elements, idle };
}

describe('IambicKeyer', () => {
  it('repeats dits while dit is held', () => {
    const k = setup();
    k.keyer.press('dit');
    k.clock.advance(119 * 3 - 1); // 3 dit cycles minus a bit
    k.keyer.release('dit');
    k.clock.advance(1000);
    expect(k.elements()).toBe('...');
    expect(k.idle()).toBe(true);
  });

  it('repeats dahs while dah is held', () => {
    const k = setup();
    k.keyer.press('dah');
    k.clock.advance(240 * 2 + 10);
    k.keyer.release('dah');
    k.clock.advance(1000);
    expect(k.elements()).toBe('---');
  });

  it('alternates while squeezed, starting with the first paddle', () => {
    const k = setup();
    k.keyer.press('dit');
    k.clock.advance(10);
    k.keyer.press('dah');
    // dit 0-60, gap -120, dah 120-300, gap -360, dit 360-420, gap -480, dah 480...
    k.clock.advanceTo(490);
    k.keyer.release('dit');
    k.keyer.release('dah');
    k.clock.advance(2000);
    expect(k.elements().startsWith('.-.-')).toBe(true);
  });

  it('Mode A stops after the current element when both are released', () => {
    const k = setup('A');
    k.keyer.press('dit');
    k.clock.advance(10);
    k.keyer.press('dah');
    k.clock.advanceTo(150); // inside the dah (120-300)
    k.keyer.release('dit');
    k.keyer.release('dah');
    k.clock.advance(2000);
    expect(k.elements()).toBe('.-');
  });

  it('Mode B adds one opposite element after a squeeze release', () => {
    const k = setup('B');
    k.keyer.press('dit');
    k.clock.advance(10);
    k.keyer.press('dah');
    k.clock.advanceTo(150);
    k.keyer.release('dit');
    k.keyer.release('dah');
    k.clock.advance(2000);
    expect(k.elements()).toBe('.-.');
  });

  it('Mode B squeeze-and-release during the first dit gives .- (not .-.)', () => {
    const k = setup('B');
    k.keyer.press('dit');
    k.clock.advance(10);
    k.keyer.press('dah');
    k.clock.advance(10);
    k.keyer.release('dit');
    k.keyer.release('dah');
    k.clock.advance(2000);
    expect(k.elements()).toBe('.-');
  });

  for (const mode of ['A', 'B'] as const) {
    it(`Mode ${mode} remembers a dah tapped during a dit`, () => {
      const k = setup(mode);
      k.keyer.press('dit');
      k.clock.advance(20);
      k.keyer.press('dah');
      k.clock.advance(10);
      k.keyer.release('dah');
      k.clock.advance(10);
      k.keyer.release('dit');
      k.clock.advance(2000);
      expect(k.elements()).toBe('.-');
    });
  }

  it('remembers a paddle pressed during the inter-element gap', () => {
    const k = setup('A');
    k.keyer.press('dah');
    k.clock.advance(10);
    k.keyer.release('dah');
    k.clock.advanceTo(200); // in the gap after the dah (180-240)
    k.keyer.press('dit');
    k.keyer.release('dit');
    k.clock.advance(2000);
    expect(k.elements()).toBe('-.');
  });

  it('builds C (-.-.) with a squeeze starting on dah, released during the last dit', () => {
    const k = setup('A');
    k.keyer.press('dah');
    k.clock.advance(5);
    k.keyer.press('dit');
    // dah 0-180, gap-240, dit 240-300, gap-360, dah 360-540, gap-600, dit 600-660
    k.clock.advanceTo(610);
    k.keyer.release('dah');
    k.keyer.release('dit');
    k.clock.advance(2000);
    expect(k.elements()).toBe('-.-.');
  });

  it('cancelPending drops the Mode B squeeze element and memory, but not held paddles', () => {
    const k = setup('B');
    k.keyer.press('dit');
    k.clock.advance(10);
    k.keyer.press('dah');
    k.clock.advanceTo(125); // dah just started: ".-" complete -> character accepted
    k.keyer.cancelPending();
    k.keyer.release('dit');
    k.keyer.release('dah');
    k.clock.advance(2000);
    expect(k.elements()).toBe('.-');

    const h = setup('B');
    h.keyer.press('dit');
    h.clock.advance(10);
    h.keyer.press('dah');
    h.clock.advanceTo(125);
    h.keyer.cancelPending();
    h.clock.advanceTo(370); // still squeezing: keeps alternating
    h.keyer.release('dit');
    h.keyer.release('dah');
    h.clock.advance(2000);
    expect(h.elements().startsWith('.-.')).toBe(true);
  });

  it('reverse swaps the paddles', () => {
    const k = setup('B', true);
    k.keyer.press('dit');
    k.clock.advance(10);
    k.keyer.release('dit');
    k.clock.advance(1000);
    expect(k.elements()).toBe('-');
  });

  it('emits balanced tone events with correct durations', () => {
    const k = setup();
    k.keyer.press('dah');
    k.clock.advance(10);
    k.keyer.release('dah');
    k.clock.advance(1000);
    const on = k.events.find((e) => e.type === 'toneOn')!;
    const off = k.events.find((e) => e.type === 'toneOff')!;
    expect(off.t - on.t).toBe(180);
    const idle = k.events.find((e) => e.type === 'idle')!;
    expect(idle.t).toBe(240);
  });

  it('ignores repeated presses and reset stops keying', () => {
    const k = setup();
    k.keyer.press('dit');
    k.keyer.press('dit');
    k.clock.advance(30);
    k.keyer.reset();
    k.clock.advance(1000);
    expect(k.elements()).toBe('.');
    expect(k.keyer.sending).toBe(false);
    expect(k.events.filter((e) => e.type === 'toneOff')).toHaveLength(1);
  });
});

describe('StraightKey', () => {
  function sk() {
    const clock = new FakeClock();
    const events: KeyerEvent[] = [];
    const key = new StraightKey({
      timings: () => T,
      scheduler: clock,
      emit: (e) => events.push(e),
    });
    return { clock, key, events };
  }

  it('short press is a dit, long press is a dah', () => {
    const s = sk();
    s.key.press();
    s.clock.advance(90); // 1.5 dits
    s.key.release();
    s.key.press();
    s.clock.advance(150); // 2.5 dits
    s.key.release();
    const els = s.events.filter((e) => e.type === 'element').map((e) => (e as { el: string }).el);
    expect(els).toEqual(['.', '-']);
    expect(s.events.filter((e) => e.type === 'idle')).toHaveLength(2);
  });

  it('honours a custom threshold and ignores double press/release', () => {
    const clock = new FakeClock();
    const events: KeyerEvent[] = [];
    const key = new StraightKey({
      timings: () => T,
      scheduler: clock,
      emit: (e) => events.push(e),
      dahThresholdDits: 3,
    });
    key.press();
    key.press();
    clock.advance(150);
    key.release();
    key.release();
    expect(events.filter((e) => e.type === 'element')).toEqual([
      { type: 'element', el: '.', t: 150 },
    ]);
  });
});

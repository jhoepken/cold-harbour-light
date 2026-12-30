import { describe, expect, it } from 'vitest';
import { attachKeyboard, type KeyboardHandlers } from '../src/input/keyboard';

type Mods = Partial<Record<'Control' | 'Shift' | 'Alt' | 'Meta', boolean>>;

function key(
  type: 'keydown' | 'keyup',
  code: string,
  mods: Mods = {},
  extra: Partial<KeyboardEvent> = {},
) {
  const ev = new Event(type);
  return Object.assign(ev, {
    code,
    key: extra.key ?? code,
    repeat: extra.repeat ?? false,
    ctrlKey: !!mods.Control,
    metaKey: !!mods.Meta,
    altKey: !!mods.Alt,
    getModifierState: (m: string) => !!mods[m as keyof Mods],
  });
}

function setup(bindings = { dit: 'ControlLeft', dah: 'ControlRight' }) {
  const target = new EventTarget();
  const log: string[] = [];
  const held = new Set<string>();
  const h: KeyboardHandlers = {
    isPlaying: () => true,
    bindings: () => bindings,
    receiveActive: () => false,
    paddle: (p, down) => {
      log.push(`${p}:${down ? 'down' : 'up'}`);
      if (down) held.add(p);
      else held.delete(p);
    },
    straight: () => {},
    clearBuffer: () => {},
    replay: () => {},
    typed: () => {},
    escape: () => {},
    releaseAll: () => held.clear(),
  };
  attachKeyboard(h, target);
  const send = (...a: Parameters<typeof key>) => target.dispatchEvent(key(...a));
  return { send, log, held, target };
}

describe('keyboard paddles with modifier keys (Ctrl adapters)', () => {
  it('normal press/release', () => {
    const k = setup();
    k.send('keydown', 'ControlLeft', { Control: true });
    k.send('keyup', 'ControlLeft', {});
    expect(k.log).toEqual(['dit:down', 'dit:up']);
  });

  it('releases both paddles when Ctrl goes up, even if one keyup was never delivered', () => {
    const k = setup();
    k.send('keydown', 'ControlLeft', { Control: true });
    k.send('keydown', 'ControlRight', { Control: true });
    // macOS: releasing ControlLeft while ControlRight is held fires nothing.
    // Final release reports only one side.
    k.send('keyup', 'ControlRight', {});
    expect(k.held.size).toBe(0);
    expect(k.log.filter((l) => l.endsWith(':up')).sort()).toEqual(['dah:up', 'dit:up']);
  });

  it('copes with a keyup labelled with the wrong side', () => {
    const k = setup();
    k.send('keydown', 'ControlLeft', { Control: true });
    k.send('keydown', 'ControlRight', { Control: true });
    k.send('keyup', 'ControlLeft', {}); // actually the right one, and the flag is already off
    expect(k.held.size).toBe(0);
  });

  it('a later key event with Ctrl up releases a stuck paddle', () => {
    const k = setup();
    k.send('keydown', 'ControlLeft', { Control: true });
    k.send('keydown', 'KeyQ', {});
    expect(k.held.size).toBe(0);
  });

  it('does not release while the modifier is still down', () => {
    const k = setup();
    k.send('keydown', 'ControlLeft', { Control: true });
    k.send('keydown', 'ControlRight', { Control: true });
    k.send('keyup', 'ControlRight', { Control: true });
    expect([...k.held]).toEqual(['dit']);
  });

  it('ignores repeats and duplicate keydowns', () => {
    const k = setup({ dit: 'KeyZ', dah: 'KeyX' });
    k.send('keydown', 'KeyZ');
    k.send('keydown', 'KeyZ', {}, { repeat: true });
    k.send('keydown', 'KeyZ');
    k.send('keyup', 'KeyZ');
    expect(k.log).toEqual(['dit:down', 'dit:up']);
  });

  it('Space and Backspace clear the buffer, also during receive, without typing an answer', () => {
    const target = new EventTarget();
    const log: string[] = [];
    let receive = false;
    attachKeyboard(
      {
        isPlaying: () => true,
        bindings: () => ({ dit: 'KeyZ', dah: 'KeyX' }),
        receiveActive: () => receive,
        paddle: () => log.push('paddle'),
        straight: (d) => log.push(`straight:${d}`),
        clearBuffer: () => log.push('clear'),
        replay: () => {},
        typed: () => log.push('typed'),
        escape: () => {},
        releaseAll: () => {},
      },
      target,
    );
    let prevented = 0;
    const send = (type: 'keydown' | 'keyup', code: string, k = code) => {
      const ev = key(type, code, {}, { key: k });
      ev.preventDefault = () => void prevented++;
      target.dispatchEvent(ev);
    };
    send('keydown', 'Space', ' ');
    send('keydown', 'Backspace');
    receive = true;
    send('keydown', 'Space', ' ');
    receive = false;
    send('keydown', 'Enter');
    send('keyup', 'Enter');
    expect(log).toEqual(['clear', 'clear', 'clear', 'straight:true', 'straight:false']);
    expect(prevented).toBeGreaterThanOrEqual(4);
  });

  it('blur releases everything', () => {
    const k = setup({ dit: 'KeyZ', dah: 'KeyX' });
    k.send('keydown', 'KeyZ');
    expect(k.held.size).toBe(1);
    k.target.dispatchEvent(new Event('blur'));
    expect(k.held.size).toBe(0);
    // the keyboard layer forgot the key too, so pressing it again works
    k.send('keydown', 'KeyZ');
    expect(k.held.size).toBe(1);
  });
});

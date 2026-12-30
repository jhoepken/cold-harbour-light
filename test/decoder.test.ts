import { describe, expect, it, vi } from 'vitest';
import { FakeClock } from '../src/cw/clock';
import { isTerminalCode, SendBuffer, type CommitResult } from '../src/cw/decoder';
import { decode, encode, keyToToken } from '../src/cw/morse';

function setup() {
  const clock = new FakeClock();
  const commits: CommitResult[] = [];
  const onChange = vi.fn();
  const buf = new SendBuffer({
    scheduler: clock,
    gapMs: () => 168,
    onCommit: (r) => commits.push(r),
    onChange,
  });
  return { clock, buf, commits, onChange };
}

describe('SendBuffer', () => {
  it('matches instantly when the expected code cannot be extended', () => {
    const { buf } = setup();
    expect(buf.append('-', 'Q')).toEqual({ kind: 'pending' });
    expect(buf.append('-', 'Q')).toEqual({ kind: 'pending' });
    expect(buf.append('.', 'Q')).toEqual({ kind: 'pending' });
    expect(buf.preview).toBe('G');
    expect(buf.append('-', 'Q')).toEqual({ kind: 'match', token: 'Q' });
    expect(buf.value).toBe('');
  });

  it('waits for the letter gap when the code is the start of another letter', () => {
    const { buf, clock, commits } = setup();
    expect(buf.append('.', 'A')).toEqual({ kind: 'pending' });
    expect(buf.append('-', 'A')).toEqual({ kind: 'pending' });
    buf.idle();
    clock.advance(168);
    expect(commits).toEqual([{ code: '.-', decoded: 'A' }]);
  });

  it('keying R when A is expected is an error, not an early A', () => {
    const { buf, clock, commits } = setup();
    buf.append('.', 'A');
    buf.append('-', 'A');
    expect(buf.append('.', 'A')).toEqual({ kind: 'pending' });
    buf.idle();
    clock.advance(168);
    expect(commits).toEqual([{ code: '.-.', decoded: 'R' }]);
  });

  it('isTerminalCode', () => {
    expect(isTerminalCode('.-')).toBe(false); // A -> R, W, L, P, ...
    expect(isTerminalCode('.')).toBe(false);
    expect(isTerminalCode('--.-')).toBe(true); // Q
    expect(isTerminalCode('-----')).toBe(true); // 0
  });

  it('ignores overrun elements after a match until the keyer pauses', () => {
    const { buf, clock, commits } = setup();
    for (const el of '-.-') buf.append(el as '.', 'C');
    expect(buf.append('.', 'C')).toEqual({ kind: 'match', token: 'C' });
    // paddle held too long: another dit in the same burst
    expect(buf.append('.', 'Q')).toEqual({ kind: 'ignored' });
    expect(buf.value).toBe('');
    buf.idle();
    clock.advance(1000);
    expect(commits).toEqual([]);
    // after the pause, keying counts again
    expect(buf.append('-', 'Q')).toEqual({ kind: 'pending' });
  });

  it('clear also ends the overrun guard', () => {
    const { buf } = setup();
    for (const el of '--.-') buf.append(el as '.', 'Q');
    buf.clear();
    for (const el of '--.') buf.append(el as '.', 'Q');
    expect(buf.append('-', 'Q')).toEqual({ kind: 'match', token: 'Q' });
  });

  it('commits a wrong letter after the gap', () => {
    const { buf, clock, commits } = setup();
    buf.append('-', 'A');
    buf.append('.', 'A');
    buf.idle();
    clock.advance(167);
    expect(commits).toEqual([]);
    clock.advance(1);
    expect(commits).toEqual([{ code: '-.', decoded: 'N' }]);
    expect(buf.value).toBe('');
  });

  it('reports undecodable codes', () => {
    const { buf, commits } = setup();
    for (const el of '......') buf.append(el as '.', 'A');
    buf.commit();
    expect(commits).toEqual([{ code: '......', decoded: undefined }]);
  });

  it('new activity cancels the pending commit', () => {
    const { buf, clock, commits } = setup();
    buf.append('.');
    buf.idle();
    clock.advance(100);
    buf.activity();
    clock.advance(500);
    expect(commits).toEqual([]);
    buf.append('-');
    buf.idle();
    clock.advance(200);
    expect(commits).toEqual([{ code: '.-', decoded: 'A' }]);
  });

  it('clear drops the buffer and pending commit; idle on empty does nothing', () => {
    const { buf, clock, commits, onChange } = setup();
    buf.idle();
    buf.append('.');
    buf.idle();
    buf.clear();
    clock.advance(1000);
    buf.commit();
    expect(commits).toEqual([]);
    expect(onChange).toHaveBeenLastCalledWith('');
  });
});

describe('morse helpers', () => {
  it('encodes and decodes', () => {
    expect(encode('SK')).toBe('...-.-');
    expect(decode('.-.-.')).toBe('AR');
    expect(encode('#')).toBeUndefined();
  });

  it('maps keys to tokens', () => {
    expect(keyToToken('a')).toBe('A');
    expect(keyToToken('+')).toBe('AR');
    expect(keyToToken('*')).toBe('SK');
    expect(keyToToken('?')).toBe('?');
    expect(keyToToken('Shift')).toBeUndefined();
    expect(keyToToken('#')).toBeUndefined();
  });
});

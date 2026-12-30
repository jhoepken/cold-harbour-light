import { describe, expect, it } from 'vitest';
import { familiarityOrder, newestGroup, spokenName } from '../src/game/familiarity';

describe('familiarity lesson', () => {
  it('uses the LICW card order (BC1_FAM_REA)', () => {
    expect(familiarityOrder(['R', 'E', 'A']).join(' ')).toBe('R E A E A R A R E R E A');
    expect(familiarityOrder(['T', 'I', 'N']).join(' ')).toBe('T I N I N T N T I T I N');
    expect(familiarityOrder(['P', 'S', 'G']).join(' ')).toBe('P S G S G P G P S P S G');
  });

  it('gives every letter equal exposure, also for larger groups', () => {
    const cards = familiarityOrder(['0', '1', '2', '3']);
    expect(cards).toHaveLength(20);
    for (const d of ['0', '1', '2', '3']) expect(cards.filter((c) => c === d)).toHaveLength(5);
    expect(familiarityOrder([])).toEqual([]);
  });

  it('speaks letters as themselves and names symbols and prosigns', () => {
    expect(spokenName('R')).toBe('R');
    expect(spokenName('7')).toBe('7');
    expect(spokenName('?')).toBe('question mark');
    expect(spokenName('AR')).toBe('A R');
  });

  it('picks the newest fully active LICW group', () => {
    expect(newestGroup(['R', 'E', 'A', 'T', 'I', 'N', 'P', 'G', 'S'])).toEqual({
      label: 'BC1 G3',
      letters: ['P', 'G', 'S'],
    });
    expect(newestGroup(['R', 'E', 'A'])).toEqual({ label: 'BC1 G1', letters: ['R', 'E', 'A'] });
    expect(newestGroup(['K', 'Q'])).toEqual({ label: 'Your letters', letters: ['K', 'Q'] });
  });
});

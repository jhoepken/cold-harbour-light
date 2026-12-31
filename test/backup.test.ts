import { describe, expect, it } from 'vitest';
import { backupFileName, makeBackup, parseBackup } from '../src/settings/backup';
import { normalizeSettings } from '../src/settings/settings';
import { emptyStats, recordAttempt } from '../src/stats/charStats';

describe('backup', () => {
  const settings = { ...normalizeSettings({}), callSign: 'DL1ABC' };
  const stats = recordAttempt(emptyStats(), { token: 'E', skill: 'copy', correct: true, at: 0 });

  it('round-trips settings and stats', () => {
    const text = JSON.stringify(makeBackup(settings, stats, 0));
    const back = parseBackup(text);
    expect(back.settings).toEqual(settings);
    expect(back.stats).toEqual(stats);
  });

  it('rejects files that are not backups', () => {
    expect(() => parseBackup('nope')).toThrow('Not a JSON file.');
    expect(() => parseBackup('{"app":"other"}')).toThrow('Not a Cold Harbour Light backup.');
    const newer = { ...makeBackup(settings, stats), version: 99 };
    expect(() => parseBackup(JSON.stringify(newer))).toThrow('newer version');
    const broken = { ...makeBackup(settings, stats), stats: 5 };
    expect(() => parseBackup(JSON.stringify(broken))).toThrow('no valid stats');
  });

  it('names the file by date', () => {
    expect(backupFileName(Date.UTC(2026, 11, 31))).toBe('cold-harbour-light-2026-12-31.json');
  });
});

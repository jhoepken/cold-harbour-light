import { isStore, type StatsStore } from '../stats/charStats';
import { normalizeSettings, type Settings } from './settings';

/** Portable copy of everything the game keeps in localStorage (settings and stats). */
export interface Backup {
  app: typeof BACKUP_APP;
  version: typeof BACKUP_VERSION;
  exportedAt: string;
  settings: Settings;
  stats: StatsStore;
}

export const BACKUP_APP = 'cold-harbour-light';
export const BACKUP_VERSION = 1;

export function makeBackup(settings: Settings, stats: StatsStore, now = Date.now()): Backup {
  return {
    app: BACKUP_APP,
    version: BACKUP_VERSION,
    exportedAt: new Date(now).toISOString(),
    settings,
    stats,
  };
}

export function backupFileName(now = Date.now()): string {
  return `cold-harbour-light-${new Date(now).toISOString().slice(0, 10)}.json`;
}

/** Parse and validate a backup file; throws a readable Error if it isn't one. */
export function parseBackup(text: string): { settings: Settings; stats: StatsStore } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('Not a JSON file.');
  }
  const b = raw as Partial<Backup> | null;
  if (!b || typeof b !== 'object' || b.app !== BACKUP_APP) {
    throw new Error('Not a Cold Harbour Light backup.');
  }
  if (typeof b.version !== 'number' || b.version > BACKUP_VERSION) {
    throw new Error('Backup is from a newer version of the game.');
  }
  if (!isStore(b.stats)) throw new Error('Backup has no valid stats.');
  return { settings: normalizeSettings(b.settings ?? {}), stats: b.stats };
}

import { ALL_CHARS } from '../cw/licw';
import type { Token } from '../cw/morse';
import type { CharStat } from '../game/session';

/** Copy = receiving by ear; send = keying a letter you read. */
export type Skill = 'copy' | 'send';
export const SKILLS: readonly Skill[] = ['copy', 'send'];

export interface SkillStat {
  hits: number;
  misses: number;
  /** What was given instead of this character ('?' = unreadable send). */
  confusions: Record<Token, number>;
  /** Response time samples (count and sum, ms). */
  rtCount: number;
  rtSumMs: number;
  /** Epoch ms of the last attempt. */
  lastAt?: number;
}

export interface DayStat {
  hits: number;
  misses: number;
}

export interface StatsStore {
  version: 1;
  chars: Record<Token, Partial<Record<Skill, SkillStat>>>;
  /** Local date 'YYYY-MM-DD' → per-skill totals. */
  days: Record<string, Partial<Record<Skill, DayStat>>>;
}

export interface Attempt {
  token: Token;
  skill: Skill;
  correct: boolean;
  /** What was given instead (wrong answers); '?' for an unreadable send. */
  given?: Token;
  /** Response time in ms, if measured. */
  responseMs?: number;
  /** Credit for a correct answer (default 1; 0.5 after a replay). */
  credit?: number;
  /** Epoch ms. */
  at: number;
}

/** Size of the moving window per character and skill (counts may be fractional). */
export const ATTEMPT_CAP = 60;
/** Days of trend history kept. */
export const DAYS_KEPT = 60;
/** Response times beyond this are treated as distraction and not averaged. */
export const MAX_RT_MS = 10_000;
export const STATS_KEY = 'cold-harbour:char-stats:v2';

export function emptyStats(): StatsStore {
  return { version: 1, chars: {}, days: {} };
}

const emptySkill = (): SkillStat => ({
  hits: 0,
  misses: 0,
  confusions: {},
  rtCount: 0,
  rtSumMs: 0,
});

/** Local calendar day, e.g. '2026-12-31'. */
export function dayKey(at: number): string {
  const d = new Date(at);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/**
 * Exponential moving window: once a character has ATTEMPT_CAP attempts, the old totals shrink
 * by one attempt's worth before each new one is added, so recent results dominate.
 */
function decay(s: SkillStat): void {
  const total = s.hits + s.misses;
  if (total + 1 <= ATTEMPT_CAP + 1e-9) return;
  const k = (ATTEMPT_CAP - 1) / total;
  s.hits *= k;
  s.misses *= k;
  for (const [t, n] of Object.entries(s.confusions)) {
    if (n * k < 0.5) delete s.confusions[t];
    else s.confusions[t] = n * k;
  }
  if (s.rtCount + 1 > ATTEMPT_CAP + 1e-9) {
    const r = (ATTEMPT_CAP - 1) / s.rtCount;
    s.rtCount *= r;
    s.rtSumMs *= r;
  }
}

/** Record one attempt (mutates and returns `store`). */
export function recordAttempt(store: StatsStore, a: Attempt): StatsStore {
  const perChar = (store.chars[a.token] ??= {});
  const s = (perChar[a.skill] ??= emptySkill());
  decay(s);
  if (a.correct) {
    const c = a.credit ?? 1;
    s.hits += c;
    s.misses += 1 - c;
  } else {
    s.misses++;
    if (a.given !== undefined && a.given !== a.token) {
      s.confusions[a.given] = (s.confusions[a.given] ?? 0) + 1;
    }
  }
  if (a.responseMs !== undefined && a.responseMs >= 0 && a.responseMs <= MAX_RT_MS) {
    s.rtCount++;
    s.rtSumMs += a.responseMs;
  }
  s.lastAt = Math.max(s.lastAt ?? 0, a.at);

  const day = (store.days[dayKey(a.at)] ??= {});
  const d = (day[a.skill] ??= { hits: 0, misses: 0 });
  if (a.correct) {
    d.hits += a.credit ?? 1;
    d.misses += 1 - (a.credit ?? 1);
  } else d.misses++;
  pruneDays(store, a.at);
  return store;
}

function pruneDays(store: StatsStore, now: number): void {
  const oldest = dayKey(now - (DAYS_KEPT - 1) * 86_400_000);
  for (const k of Object.keys(store.days)) if (k < oldest) delete store.days[k];
}

/** Hits/misses per character with copy and send combined (for weak-character weighting). */
export function combinedStats(store: StatsStore): Record<Token, CharStat> {
  const out: Record<Token, CharStat> = {};
  for (const [token, skills] of Object.entries(store.chars)) {
    let hits = 0;
    let misses = 0;
    for (const sk of SKILLS) {
      hits += skills[sk]?.hits ?? 0;
      misses += skills[sk]?.misses ?? 0;
    }
    if (hits + misses > 0) out[token] = { hits, misses };
  }
  return out;
}

export type SkillFilter = Skill | 'both';

export interface StatRow {
  token: Token;
  attempts: number;
  hits: number;
  /** 0..1, or undefined without attempts. */
  accuracy: number | undefined;
  avgResponseMs: number | undefined;
  /** Most frequent confusions first. */
  confusions: { token: Token; count: number }[];
  lastAt: number | undefined;
}

function rowFor(
  token: Token,
  skills: Partial<Record<Skill, SkillStat>>,
  filter: SkillFilter,
): StatRow {
  const parts = (filter === 'both' ? SKILLS : [filter])
    .map((sk) => skills[sk])
    .filter((s): s is SkillStat => s !== undefined);
  let hits = 0;
  let misses = 0;
  let rtCount = 0;
  let rtSum = 0;
  let lastAt: number | undefined;
  const conf: Record<Token, number> = {};
  for (const s of parts) {
    hits += s.hits;
    misses += s.misses;
    rtCount += s.rtCount;
    rtSum += s.rtSumMs;
    if (s.lastAt !== undefined) lastAt = Math.max(lastAt ?? 0, s.lastAt);
    for (const [t, n] of Object.entries(s.confusions)) conf[t] = (conf[t] ?? 0) + n;
  }
  const attempts = hits + misses;
  return {
    token,
    attempts,
    hits,
    accuracy: attempts > 0 ? hits / attempts : undefined,
    avgResponseMs: rtCount > 0 ? rtSum / rtCount : undefined,
    confusions: Object.entries(conf)
      .map(([t, count]) => ({ token: t, count }))
      .sort((a, b) => b.count - a.count || a.token.localeCompare(b.token)),
    lastAt,
  };
}

export type SortMode = 'worst' | 'course';

/**
 * Table rows for the stats page. `include` adds characters without attempts (e.g. the active
 * set). 'worst' sorts lowest accuracy first (unpractised last); 'course' follows LICW order.
 */
export function statRows(
  store: StatsStore,
  filter: SkillFilter,
  sort: SortMode,
  include: readonly Token[] = [],
): StatRow[] {
  const tokens = new Set([...include, ...Object.keys(store.chars)]);
  const rows = [...tokens].map((t) => rowFor(t, store.chars[t] ?? {}, filter));
  const visible = rows.filter((r) => r.attempts > 0 || include.includes(r.token));
  const order = (t: Token) => {
    const i = ALL_CHARS.indexOf(t);
    return i < 0 ? ALL_CHARS.length : i;
  };
  if (sort === 'course') return visible.sort((a, b) => order(a.token) - order(b.token));
  return visible.sort((a, b) => {
    if (a.accuracy === undefined || b.accuracy === undefined) {
      return (
        (a.accuracy === undefined ? 1 : 0) - (b.accuracy === undefined ? 1 : 0) ||
        order(a.token) - order(b.token)
      );
    }
    return a.accuracy - b.accuracy || b.attempts - a.attempts || order(a.token) - order(b.token);
  });
}

export interface DayPoint {
  day: string;
  hits: number;
  attempts: number;
  accuracy: number | undefined;
}

/** The last `n` days up to `now` (oldest first), including days without practice. */
export function dailyTrend(
  store: StatsStore,
  filter: SkillFilter,
  n: number,
  now: number,
): DayPoint[] {
  const out: DayPoint[] = [];
  for (let i = n - 1; i >= 0; i--) {
    // Step back by calendar day at local noon to avoid DST edge cases.
    const d = new Date(now);
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() - i);
    const key = dayKey(d.getTime());
    const day = store.days[key] ?? {};
    let hits = 0;
    let attempts = 0;
    for (const sk of filter === 'both' ? SKILLS : [filter]) {
      hits += day[sk]?.hits ?? 0;
      attempts += (day[sk]?.hits ?? 0) + (day[sk]?.misses ?? 0);
    }
    out.push({ day: key, hits, attempts, accuracy: attempts > 0 ? hits / attempts : undefined });
  }
  return out;
}

export interface Summary {
  attempts: number;
  accuracy: number | undefined;
  today: number;
}

export function summary(store: StatsStore, filter: SkillFilter, now: number): Summary {
  let hits = 0;
  let attempts = 0;
  for (const skills of Object.values(store.chars)) {
    for (const sk of filter === 'both' ? SKILLS : [filter]) {
      hits += skills[sk]?.hits ?? 0;
      attempts += (skills[sk]?.hits ?? 0) + (skills[sk]?.misses ?? 0);
    }
  }
  const today = dailyTrend(store, filter, 1, now)[0]!;
  return { attempts, accuracy: attempts > 0 ? hits / attempts : undefined, today: today.attempts };
}

/** "just now", "5 min ago", "3 h ago", "2 d ago", "never". */
export function formatAgo(at: number | undefined, now: number): string {
  if (at === undefined) return 'never';
  const s = Math.max(0, (now - at) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86_400)} d ago`;
}

export function isStore(v: unknown): v is StatsStore {
  return (
    !!v &&
    typeof v === 'object' &&
    (v as StatsStore).version === 1 &&
    typeof (v as StatsStore).chars === 'object' &&
    typeof (v as StatsStore).days === 'object'
  );
}

export function loadStats(store: Pick<Storage, 'getItem'> | undefined): StatsStore {
  try {
    const raw: unknown = JSON.parse(store?.getItem(STATS_KEY) ?? 'null');
    return isStore(raw) ? raw : emptyStats();
  } catch {
    return emptyStats();
  }
}

export function saveStats(store: Pick<Storage, 'setItem'> | undefined, stats: StatsStore): void {
  try {
    store?.setItem(STATS_KEY, JSON.stringify(stats));
  } catch {
    // storage unavailable; stats stay in memory
  }
}

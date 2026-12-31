import { MORSE_MAP, type Token } from '../cw/morse';
import {
  dailyTrend,
  formatAgo,
  statRows,
  summary,
  type SkillFilter,
  type SortMode,
  type StatsStore,
} from '../stats/charStats';
import { $, el, show } from './dom';

export const TREND_DAYS = 14;

const pct = (x: number | undefined) => (x === undefined ? '—' : `${Math.round(x * 100)}%`);
const secs = (ms: number | undefined) => (ms === undefined ? '—' : `${(ms / 1000).toFixed(1)} s`);

/** Same colour bands as the readiness check: red < 80 %, amber < 90 %, green otherwise. */
function band(acc: number | undefined): string {
  if (acc === undefined) return 'bg-slate-600';
  return acc < 0.8 ? 'bg-rose-400' : acc < 0.9 ? 'bg-amber-400' : 'bg-emerald-400';
}

export interface StatsView {
  filter: SkillFilter;
  sort: SortMode;
}

export function openStatsPage(): void {
  show($('statsModal'), true, 'flex');
}

export function closeStatsPage(): void {
  show($('statsModal'), false, 'flex');
}

export function isStatsPageOpen(): boolean {
  return !$('statsModal').classList.contains('hidden');
}

function card(label: string, value: string, sub: string): HTMLElement {
  return el('div', 'rounded-xl border border-amber-500/25 bg-black/40 px-3 py-2 text-center', [
    el('div', 'text-[10px] text-slate-400', [label]),
    el('div', 'text-2xl font-bold text-slate-100 leading-tight', [value]),
    el('div', 'text-[10px] text-slate-500', [sub]),
  ]);
}

export function renderStatsPage(
  stats: StatsStore,
  view: StatsView,
  activeChars: readonly Token[],
  focus: readonly Token[],
  now = Date.now(),
): void {
  document
    .querySelectorAll<HTMLElement>('.stats-filter')
    .forEach((b) => b.classList.toggle('btn-brass-active', b.dataset.filter === view.filter));
  document
    .querySelectorAll<HTMLElement>('.stats-sort')
    .forEach((b) => b.classList.toggle('btn-brass-active', b.dataset.sort === view.sort));

  // Summary
  const copy = summary(stats, 'copy', now);
  const send = summary(stats, 'send', now);
  const both = summary(stats, 'both', now);
  $('statsSummary').replaceChildren(
    card('COPY (RECEIVE)', pct(copy.accuracy), `${Math.round(copy.attempts)} attempts`),
    card('SEND (KEYING)', pct(send.accuracy), `${Math.round(send.attempts)} attempts`),
    card('TODAY', String(both.today), 'letters practised'),
  );

  // Daily trend
  const trend = dailyTrend(stats, view.filter, TREND_DAYS, now);
  const maxAttempts = Math.max(1, ...trend.map((d) => d.attempts));
  $('statsTrend').replaceChildren(
    ...trend.map((d) =>
      el('div', 'flex-1 flex flex-col items-center justify-end gap-0.5 min-w-0', [
        el('div', 'text-[9px] text-slate-300 h-3', [d.attempts > 0 ? pct(d.accuracy) : '']),
        (() => {
          const bar = el('div', `w-full max-w-[22px] rounded-t ${band(d.accuracy)}`);
          bar.style.height = `${Math.max(d.attempts > 0 ? 4 : 1, (d.attempts / maxAttempts) * 56)}px`;
          bar.title = `${d.day}: ${d.attempts} letters, ${pct(d.accuracy)}`;
          return bar;
        })(),
        el('div', 'text-[9px] text-slate-500', [d.day.slice(8)]),
      ]),
    ),
  );

  // Per-character table
  const rows = statRows(stats, view.filter, view.sort, activeChars);
  const focusSet = new Set(focus);
  const active = new Set(activeChars);
  $('statsTable').replaceChildren(
    ...rows.map((r) => {
      const accBar = el('div', 'h-1.5 w-20 rounded bg-white/10 overflow-hidden');
      const fill = el('div', `h-full ${band(r.accuracy)}`);
      fill.style.width = `${Math.round((r.accuracy ?? 0) * 100)}%`;
      accBar.append(fill);
      const conf = r.confusions
        .slice(0, 3)
        .map((c) => `${c.token}×${Math.round(c.count)}`)
        .join(' ');
      return el('tr', `border-t border-white/5 ${active.has(r.token) ? '' : 'opacity-60'}`, [
        el('td', 'py-1 pr-2 font-bold text-amber-200 text-base', [
          r.token,
          focusSet.has(r.token) ? el('span', 'ml-1 text-violet-300 text-xs', ['★']) : '',
        ]),
        el('td', 'pr-2 text-slate-400 tracking-widest', [MORSE_MAP[r.token] ?? '']),
        el('td', 'pr-2', [
          el('div', 'flex items-center gap-2', [
            accBar,
            el('span', 'text-slate-200', [pct(r.accuracy)]),
          ]),
        ]),
        el('td', 'pr-2 text-right text-slate-300', [String(Math.round(r.attempts))]),
        el('td', 'pr-2 text-right text-slate-300', [secs(r.avgResponseMs)]),
        el('td', 'pr-2 text-rose-200', [conf || '—']),
        el('td', 'text-slate-400 whitespace-nowrap', [formatAgo(r.lastAt, now)]),
      ]);
    }),
  );
  show(
    $('statsEmpty'),
    rows.every((r) => r.attempts === 0),
  );
}

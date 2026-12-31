import { nextTriplet } from '../cw/licw';
import { newestGroup } from '../game/familiarity';
import { MORSE_MAP, type Token } from '../cw/morse';
import { rankStats } from '../game/session';
import {
  DRILL_PROMPTS,
  PASS_OVERALL,
  PASS_PER_LETTER,
  type DrillResult,
  type ReadinessDrill,
} from '../game/readiness';
import { $, el, show } from './dom';

const pct = (x: number) => `${Math.round(x * 100)}%`;

/** "Next: BC1 G3 — P G S" for the current pool. */
export function nextTripletLabel(pool: readonly Token[]): string {
  const next = nextTriplet(pool);
  return next
    ? `Next: ${next.group.label} — ${next.added.join(' ')}`
    : 'All LICW groups are active.';
}

export function renderReadinessHint(pool: readonly Token[]): void {
  const g = newestGroup(pool);
  $('btnFamiliarity').textContent = `FAMILIARITY: ${g.letters.join(' ')}`;
  $('readinessNext').textContent =
    `${DRILL_PROMPTS} three-letter groups on your ${pool.length} letters. ` +
    `Pass with ${pct(PASS_OVERALL)} overall and ${pct(PASS_PER_LETTER)} per letter. ${nextTripletLabel(pool)}`;
}

export function showDrillPanel(visible: boolean): void {
  show($('drillPanel'), visible, 'flex');
}

/** Panel texts and whether the letters are shown (send practice: you read and key them). */
export interface DrillPanelOptions {
  title: string;
  hint: string;
  footer: string;
  reveal: boolean;
}

export function readinessPanel(pool: readonly Token[]): DrillPanelOptions {
  return {
    title: 'READINESS CHECK',
    hint: 'Copy the group and type its 3 letters • [Tab] replay • [Esc] abandon',
    footer: nextTripletLabel(pool),
    reveal: false,
  };
}

export function renderDrillPanel(drill: ReadinessDrill, opts: DrillPanelOptions): void {
  $('drillPanelTitle').textContent = opts.title;
  $('drillHint').textContent = opts.hint;
  const n = Math.min(drill.position + 1, drill.groups.length);
  $('drillProgress').textContent = `${n}/${drill.groups.length}`;
  $('drillBar').style.width = `${(drill.position / drill.groups.length) * 100}%`;
  const r = drill.result();
  $('drillAcc').textContent = r.total === 0 ? '—' : pct(r.overall);
  $('drillReplays').textContent = String(drill.replays);
  $('drillNext').textContent = opts.footer;

  const group = drill.current ?? [];
  $('drillCells').replaceChildren(
    ...group.map((_, i) => {
      const mark = drill.marks[i];
      const cls =
        mark === undefined
          ? i === drill.marks.length
            ? 'border-cyan-300 text-cyan-200 bg-cyan-500/15'
            : 'border-slate-600 text-slate-500'
          : mark
            ? 'border-emerald-400 text-emerald-300 bg-emerald-500/15'
            : 'border-rose-400 text-rose-300 bg-rose-500/15';
      const text = mark === undefined ? (opts.reveal ? group[i]! : '?') : mark ? '✓' : '✗';
      return el(
        'span',
        `w-9 h-10 rounded-md border-2 flex items-center justify-center text-xl font-bold ${cls}`,
        [text],
      );
    }),
  );
}

/** Colour bands at this check's thresholds: red below the per-letter pass, amber below overall. */
function drillBand(pct100: number): keyof typeof BAND_CLASS {
  return pct100 < PASS_PER_LETTER * 100 ? 'bad' : pct100 < PASS_OVERALL * 100 ? 'ok' : 'good';
}

const BAND_CLASS = {
  bad: 'border-rose-500/70 text-rose-300',
  ok: 'border-amber-400/70 text-amber-200',
  good: 'border-emerald-500/70 text-emerald-300',
} as const;

export function showDrillResult(visible: boolean): void {
  show($('drillResult'), visible, 'flex');
}

/** `outcome` describes what happened to the pool (e.g. "BC1 G3 added: P G S"). */
export function renderDrillResult(
  drill: ReadinessDrill,
  result: DrillResult,
  outcome: string,
  heading?: { title: string; subtitle: string; good: boolean },
): void {
  const h = heading ?? {
    title: result.pass ? 'READY FOR THE NEXT TRIPLET' : 'NOT YET',
    subtitle: 'READINESS CHECK',
    good: result.pass,
  };
  const title = $('drillTitle');
  title.textContent = h.title;
  title.className = `text-2xl font-bold tracking-widest text-center ${
    h.good ? 'text-emerald-300 cyan-glow' : 'text-amber-200 amber-glow'
  }`;
  $('drillSubtitle').textContent = h.subtitle;
  $('drillOverall').textContent = pct(result.overall);
  const correct = Number.isInteger(result.correct) ? result.correct : result.correct.toFixed(1);
  $('drillCount').textContent =
    `${correct}/${result.total} letters` + (drill.replays > 0 ? ` • ${drill.replays} replays` : '');
  $('drillOutcome').textContent = outcome;
  $('drillBreakdown').replaceChildren(
    ...rankStats(drill.stats).map((r) =>
      el(
        'div',
        `border ${BAND_CLASS[drillBand(r.pct)]} rounded-lg p-2 flex items-center justify-between bg-black/40 text-xs`,
        [
          el('span', 'font-bold text-sm', [
            `${r.token} `,
            el('span', 'opacity-60 text-[10px]', [MORSE_MAP[r.token] ?? '']),
          ]),
          el('span', '', [`${r.pct}% (${r.hits}/${r.hits + r.misses})`]),
        ],
      ),
    ),
  );
}

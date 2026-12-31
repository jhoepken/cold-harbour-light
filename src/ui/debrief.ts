import { MORSE_MAP } from '../cw/morse';
import {
  accuracyBand,
  formatClock,
  rankStats,
  type EndReason,
  type Session,
} from '../game/session';
import { SHIFT_MIN_ACCURACY } from '../game/riftSession';
import { $, el } from './dom';

const BAND_CLASS = {
  bad: 'border-rose-500/70 text-rose-300',
  ok: 'border-amber-400/70 text-amber-200',
  good: 'border-emerald-500/70 text-emerald-300',
} as const;

const TITLES: Record<EndReason, { title: string; cls: string }> = {
  lives: { title: 'BEACON DARK', cls: 'text-rose-400 danger-glow' },
  timeUp: { title: 'WATCH ENDED', cls: 'text-amber-200 amber-glow' },
  allGroups: { title: 'ALL CHANNELS CLEARED', cls: 'text-cyan-200 cyan-glow' },
  shiftCleared: { title: 'SHIFT CLEARED', cls: 'text-emerald-300 cyan-glow' },
  shiftFailed: { title: 'THE STORM HOLDS', cls: 'text-violet-300 danger-glow' },
};

/** Extra line for Storm Shift runs, e.g. "TIER 3 • MIDNIGHT SQUALL • SEED 1234 • 72%". */
export interface ShiftSummary {
  tier: number;
  biome: string;
  seed: number;
  progress: number;
  unlocked?: number;
  /** Guardian cleared, but accuracy below SHIFT_MIN_ACCURACY: no tier unlock. */
  uncertified?: boolean;
  /** Code of this shift, and of the next tier after a clear. */
  code?: string;
  nextCode?: string;
}

function statTile(label: string, value: string): HTMLElement {
  return el('div', 'rounded-lg border border-amber-500/25 bg-black/40 p-2 text-center', [
    el('div', 'text-[10px] text-slate-400', [label]),
    el('div', 'text-xl font-bold text-slate-100 leading-tight', [value]),
  ]);
}

export function renderDebrief(
  session: Session,
  callSign = '',
  endedEarly = false,
  shift?: ShiftSummary,
): void {
  const line = $('resShift');
  line.classList.toggle('hidden', !shift);
  if (shift) {
    const lines = [
      `TIER ${shift.tier} • ${shift.biome.toUpperCase()} • ${Math.round(shift.progress)}%` +
        (shift.unlocked ? ` • TIER ${shift.unlocked} UNLOCKED` : ''),
    ];
    if (shift.uncertified) {
      lines.push(
        `NOT CERTIFIED: ${session.accuracy}% < ${SHIFT_MIN_ACCURACY}% ACCURACY • TIER ${shift.tier + 1} STAYS LOCKED`,
      );
    }
    if (shift.code) lines.push(`SHIFT CODE  ${shift.code}`);
    if (shift.nextCode) lines.push(`TIER ${shift.unlocked} CODE  ${shift.nextCode}`);
    line.textContent = lines.join('\n');
  }
  const t = endedEarly
    ? { title: 'WATCH STOOD DOWN', cls: 'text-amber-200 amber-glow' }
    : shift?.uncertified
      ? { title: 'SHIFT CLEARED, NOT CERTIFIED', cls: 'text-amber-200 amber-glow' }
      : TITLES[session.endReason ?? 'lives'];
  const title = $('resTitle');
  title.textContent = t.title;
  title.className = `text-3xl font-bold tracking-widest text-center ${t.cls}`;

  const call = $('resCallSign');
  call.textContent = callSign ? `OP ${callSign}` : '';
  call.classList.toggle('hidden', !callSign);

  $('resScore').textContent = String(session.score);
  $('resAcc').textContent = `${session.accuracy}%`;
  $('resWave').textContent = String(session.wave);
  $('resLevel').textContent = String(session.level);

  const s = session.stats;
  $('resStats').replaceChildren(
    statTile('WATCH TIME', formatClock(s.elapsed)),
    statTile('VESSELS CLEARED', String(s.enemiesDestroyed)),
    statTile('CHARS OK', String(s.charsCorrect)),
    statTile('CHARS WRONG', String(s.charsWrong)),
    statTile('SEND RESETS', String(s.resets)),
    statTile('CHARS / MIN', String(session.charsPerMinute)),
    statTile('BEST COMBO', `x${s.bestCombo}`),
    statTile('VESSELS LOST', String(s.damageTaken)),
    statTile('REPLAYS', String(s.replays)),
  );

  const ranked = rankStats(session.charStats);
  const box = $('resBreakdown');
  if (ranked.length === 0) {
    box.replaceChildren(
      el('div', 'col-span-full text-center text-xs text-slate-500 py-4', ['No characters logged.']),
    );
    return;
  }
  box.replaceChildren(
    ...ranked.map((r) =>
      el(
        'div',
        `border ${BAND_CLASS[accuracyBand(r.pct)]} rounded-lg p-2 flex items-center justify-between bg-black/40 text-xs`,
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

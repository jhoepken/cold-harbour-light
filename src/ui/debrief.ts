import { MORSE_MAP } from '../cw/morse';
import {
  accuracyBand,
  formatClock,
  rankStats,
  type EndReason,
  type Session,
} from '../game/session';
import { $, el } from './dom';

const BAND_CLASS = {
  bad: 'border-rose-500 text-rose-400',
  ok: 'border-amber-400 text-amber-300',
  good: 'border-emerald-500 text-emerald-300',
} as const;

const TITLES: Record<EndReason, { title: string; cls: string }> = {
  lives: { title: 'SIGNAL LOST', cls: 'text-rose-500 glow-red' },
  timeUp: { title: 'TIME UP', cls: 'text-amber-300 glow-amber' },
  allGroups: { title: 'ALL GROUPS CLEARED', cls: 'text-emerald-300 glow-text' },
};

function statTile(label: string, value: string): HTMLElement {
  return el('div', 'bg-black/50 border border-emerald-500/30 rounded-lg p-2 text-center', [
    el('div', 'text-[10px] text-emerald-400/70', [label]),
    el('div', 'font-retro text-2xl text-emerald-200 leading-none', [value]),
  ]);
}

export function renderDebrief(session: Session, callSign = ''): void {
  const call = $('resCallSign');
  call.textContent = callSign ? `OP ${callSign}` : '';
  call.classList.toggle('hidden', !callSign);

  const t = TITLES[session.endReason ?? 'lives'];
  const title = $('resTitle');
  title.textContent = t.title;
  title.className = `font-retro text-5xl text-center leading-none ${t.cls}`;

  $('resScore').textContent = String(session.score);
  $('resAcc').textContent = `${session.accuracy}%`;
  $('resWave').textContent = String(session.wave);
  $('resLevel').textContent = String(session.level);

  const s = session.stats;
  $('resStats').replaceChildren(
    statTile('PLAY TIME', formatClock(s.elapsed)),
    statTile('ENEMIES DOWN', String(s.enemiesDestroyed)),
    statTile('CHARS OK', String(s.charsCorrect)),
    statTile('CHARS WRONG', String(s.charsWrong)),
    statTile('SEND RESETS', String(s.resets)),
    statTile('CHARS / MIN', String(session.charsPerMinute)),
    statTile('BEST COMBO', `x${s.bestCombo}`),
    statTile('HITS TAKEN', String(s.damageTaken)),
  );

  const ranked = rankStats(session.charStats);
  const box = $('resBreakdown');
  if (ranked.length === 0) {
    box.replaceChildren(
      el('div', 'col-span-full text-center text-xs text-emerald-400/60 py-4', [
        'No characters recorded.',
      ]),
    );
    return;
  }
  box.replaceChildren(
    ...ranked.map((r) =>
      el(
        'div',
        `border ${BAND_CLASS[accuracyBand(r.pct)]} rounded-lg p-2 flex items-center justify-between bg-black/50 text-xs`,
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

import { MORSE_MAP, type Token } from '../cw/morse';
import { $, el, show } from './dom';

export function showFamiliarityPanel(visible: boolean): void {
  show($('famPanel'), visible, 'flex');
}

/** Big letter card with its dit/dah pattern. `phase` describes what is happening. */
export function renderFamiliarityCard(
  label: string,
  card: Token | undefined,
  index: number,
  total: number,
  phase: string,
  paused: boolean,
): void {
  $('famTitle').textContent = `FAMILIARITY • ${label}`;
  $('famProgress').textContent = `${Math.min(index + 1, total)}/${total}`;
  $('famBar').style.width = `${(index / Math.max(1, total)) * 100}%`;
  $('famLetter').textContent = card ?? '✓';
  $('famPhase').textContent = phase;
  const code = card ? (MORSE_MAP[card] ?? '') : '';
  $('famPattern').replaceChildren(
    ...[...code].map((c) =>
      el('span', `inline-block h-3 rounded-full bg-amber-300 ${c === '.' ? 'w-3' : 'w-9'}`),
    ),
  );
  $('btnFamPause').textContent = paused ? '▶ RESUME' : '⏸ PAUSE';
  show($('famDone'), card === undefined, 'flex');
  show($('famControls'), card !== undefined, 'flex');
}

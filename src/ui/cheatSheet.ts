import { MORSE_MAP, type Token } from '../cw/morse';
import { $, el, show } from './dom';

export function openCheatSheet(chars: readonly Token[]): void {
  $('cheatSheetGrid').replaceChildren(
    ...chars.map((ch) =>
      el('div', 'border border-amber-500/30 rounded-lg p-2 text-center bg-black/40', [
        el('div', 'text-lg font-bold text-amber-200', [ch]),
        el('div', 'text-sm text-cyan-300 tracking-widest', [
          (MORSE_MAP[ch] ?? '').replace(/\./g, '·').replace(/-/g, '—'),
        ]),
      ]),
    ),
  );
  show($('cheatSheetModal'), true, 'flex');
}

export function closeCheatSheet(): void {
  show($('cheatSheetModal'), false, 'flex');
}

export function isCheatSheetOpen(): boolean {
  return !$('cheatSheetModal').classList.contains('hidden');
}

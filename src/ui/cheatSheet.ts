import { MORSE_MAP, type Token } from '../cw/morse';
import { $, el } from './dom';

export function openCheatSheet(chars: readonly Token[]): void {
  const grid = $('cheatSheetGrid');
  grid.replaceChildren(
    ...chars.map((ch) =>
      el('div', 'border border-emerald-500/30 rounded-lg p-2 text-center bg-black/50', [
        el('div', 'text-lg font-bold text-emerald-300', [ch]),
        el('div', 'text-sm text-amber-300 tracking-widest', [MORSE_MAP[ch] ?? '']),
      ]),
    ),
  );
  $('cheatSheetModal').classList.remove('hidden');
}

export function closeCheatSheet(): void {
  $('cheatSheetModal').classList.add('hidden');
}

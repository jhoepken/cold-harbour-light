import { ALL_CHARS, LICW_GROUPS, PRESETS, type PresetId } from '../cw/licw';
import { wordsForPool, type TargetKind } from '../cw/drills';
import { formatClock, type GameMode, type LevelEnd } from '../game/session';
import { normalizeCallSign, type Settings } from '../settings/settings';
import { $, el } from './dom';

const MODE_DESC: Record<GameMode, string> = {
  SEND: 'Targets display characters. Key the Morse code using your 2-key paddle (Dit/Dah) or straight key [Enter]. [Space] clears the buffer.',
  RECEIVE:
    'Targets transmit Morse audio. Type the decoded character on your keyboard to vaporize them.',
  MIXED: 'Targets alternate randomly between Send (keying) and Receive (copying)!',
};

const SELECTED = ['bg-emerald-500/30', 'border-amber-400'];

export interface StartScreenHandlers {
  /** Called after any setting changed; `s` is the same mutable settings object. */
  onChange(s: Settings): void;
  onStart(): void;
  onCheatSheet(): void;
}

function selectButton(selector: string, attr: string, value: string): void {
  document.querySelectorAll<HTMLElement>(selector).forEach((b) => {
    b.classList.remove('bg-emerald-500/20', ...SELECTED);
    if (b.dataset[attr] === value) b.classList.add(...SELECTED);
  });
}

function range(id: string): HTMLInputElement {
  return $<HTMLInputElement>(id);
}

export function initStartScreen(s: Settings, h: StartScreenHandlers): void {
  const changed = () => h.onChange(s);

  // Operator call sign
  const callSign = $<HTMLInputElement>('inpCallSign');
  callSign.value = s.callSign;
  callSign.addEventListener('input', () => {
    const clean = normalizeCallSign(callSign.value);
    if (callSign.value !== clean) callSign.value = clean;
    s.callSign = clean;
    changed();
  });

  // Mode / target
  const applyMode = () => {
    selectButton('.mode-btn', 'mode', s.mode);
    $('modeDesc').textContent = MODE_DESC[s.mode];
  };
  document.querySelectorAll<HTMLElement>('.mode-btn').forEach((b) =>
    b.addEventListener('click', () => {
      s.mode = b.dataset.mode as GameMode;
      applyMode();
      changed();
    }),
  );
  document.querySelectorAll<HTMLElement>('.target-btn').forEach((b) =>
    b.addEventListener('click', () => {
      s.targetKind = b.dataset.target as TargetKind;
      selectButton('.target-btn', 'target', s.targetKind);
      updateLenHint();
      changed();
    }),
  );
  applyMode();
  selectButton('.target-btn', 'target', s.targetKind);

  // Characters per enemy: moving one slider past the other drags it along.
  const minChars = range('inpMinChars');
  const maxChars = range('inpMaxChars');
  const syncLen = () => {
    minChars.value = String(s.minChars);
    maxChars.value = String(s.maxChars);
    $('valMinChars').textContent = String(s.minChars);
    $('valMaxChars').textContent = String(s.maxChars);
    updateLenHint();
  };
  minChars.addEventListener('input', () => {
    s.minChars = +minChars.value;
    s.maxChars = Math.max(s.maxChars, s.minChars);
    syncLen();
    changed();
  });
  maxChars.addEventListener('input', () => {
    s.maxChars = +maxChars.value;
    s.minChars = Math.min(s.minChars, s.maxChars);
    syncLen();
    changed();
  });
  function updateLenHint(): void {
    const len = s.minChars === s.maxChars ? `${s.minChars}` : `${s.minChars}–${s.maxChars}`;
    if (s.targetKind === 'RANDOM') {
      $('targetLenHint').textContent = `Each enemy carries ${len} random character(s).`;
      return;
    }
    const n = wordsForPool(s.activeChars).filter(
      (w) => w.length >= s.minChars && w.length <= s.maxChars,
    ).length;
    $('targetLenHint').textContent =
      n > 0
        ? `${n} word(s) with ${len} letters fit your active characters.`
        : `No words with ${len} letters fit your active characters — random groups are used instead.`;
  }

  // Timing sliders
  const charWpm = range('inpCharWpm');
  const effWpm = range('inpEffWpm');
  const syncWpm = () => {
    charWpm.value = String(s.charWpm);
    effWpm.value = String(s.effWpm);
    $('valCharWpm').textContent = `${s.charWpm} WPM`;
    $('valEffWpm').textContent = `${s.effWpm} WPM`;
  };
  charWpm.addEventListener('input', () => {
    s.charWpm = +charWpm.value;
    s.effWpm = Math.min(s.effWpm, s.charWpm);
    syncWpm();
    changed();
  });
  effWpm.addEventListener('input', () => {
    s.effWpm = Math.min(+effWpm.value, s.charWpm);
    syncWpm();
    changed();
  });
  syncWpm();

  const slider = (
    id: string,
    valId: string,
    get: () => number,
    set: (v: number) => void,
    fmt: (v: number) => string,
  ) => {
    const input = range(id);
    input.value = String(get());
    $(valId).textContent = fmt(get());
    input.addEventListener('input', () => {
      set(+input.value);
      $(valId).textContent = fmt(get());
      changed();
    });
  };
  slider(
    'inpToneHz',
    'valToneHz',
    () => s.toneHz,
    (v) => (s.toneHz = v),
    String,
  );
  slider(
    'inpVolume',
    'valVolume',
    () => Math.round(s.volume * 100),
    (v) => (s.volume = v / 100),
    (v) => `${v}%`,
  );
  slider(
    'inpGapDits',
    'valGapDits',
    () => s.gapDits,
    (v) => (s.gapDits = v),
    (v) => `${v.toFixed(1)} dits`,
  );
  slider(
    'inpEnemySpeed',
    'valEnemySpeed',
    () => s.enemySpeed,
    (v) => (s.enemySpeed = v),
    String,
  );

  // Level timer
  const applyLevelEnd = () => {
    selectButton('.levelend-btn', 'levelend', s.levelEnd);
    $('levelEndDesc').textContent =
      s.levelSeconds === 0
        ? 'No timer: the run lasts until you lose all shields.'
        : s.levelEnd === 'STOP'
          ? 'When the timer runs out, the run ends with the debrief.'
          : 'When the timer runs out, the field clears and the next LICW triplet is added to your active characters.';
  };
  slider(
    'inpLevelSeconds',
    'valLevelSeconds',
    () => s.levelSeconds,
    (v) => {
      s.levelSeconds = v;
      applyLevelEnd();
    },
    (v) => (v === 0 ? 'OFF' : formatClock(v)),
  );
  document.querySelectorAll<HTMLElement>('.levelend-btn').forEach((b) =>
    b.addEventListener('click', () => {
      s.levelEnd = b.dataset.levelend as LevelEnd;
      applyLevelEnd();
      changed();
    }),
  );
  applyLevelEnd();

  // Keyer
  const reverse = $<HTMLInputElement>('chkReversePaddle');
  reverse.checked = s.reversePaddle;
  reverse.addEventListener('change', () => {
    s.reversePaddle = reverse.checked;
    changed();
  });
  const hints = $<HTMLInputElement>('chkShowHints');
  hints.checked = s.showMorseHints;
  hints.addEventListener('change', () => {
    s.showMorseHints = hints.checked;
    changed();
  });
  const iambic = $('btnIambicMode');
  iambic.textContent = `MODE ${s.iambicMode}`;
  iambic.addEventListener('click', () => {
    s.iambicMode = s.iambicMode === 'B' ? 'A' : 'B';
    iambic.textContent = `MODE ${s.iambicMode}`;
    changed();
  });

  // Click-to-bind for USB 2-key adapters
  let binding: 'dit' | 'dah' | null = null;
  const bindLabels = () => {
    $('bindDitLabel').textContent = binding === 'dit' ? 'PRESS KEY...' : s.ditKey;
    $('bindDahLabel').textContent = binding === 'dah' ? 'PRESS KEY...' : s.dahKey;
  };
  $('btnBindDit').addEventListener('click', () => ((binding = 'dit'), bindLabels()));
  $('btnBindDah').addEventListener('click', () => ((binding = 'dah'), bindLabels()));
  window.addEventListener(
    'keydown',
    (e) => {
      if (!binding) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.code !== 'Escape') {
        if (binding === 'dit') s.ditKey = e.code;
        else s.dahKey = e.code;
        changed();
      }
      binding = null;
      bindLabels();
    },
    { capture: true },
  );
  bindLabels();

  // Character sets
  document.querySelectorAll<HTMLElement>('.preset-btn').forEach((b) =>
    b.addEventListener('click', () => {
      s.activeChars = [...PRESETS[b.dataset.preset as PresetId].chars];
      renderChars();
      changed();
    }),
  );

  const renderChars = () => {
    const active = new Set(s.activeChars);
    const setActive = (next: Set<string>) => {
      if (next.size === 0) next.add('E');
      s.activeChars = ALL_CHARS.filter((c) => next.has(c));
      renderChars();
      changed();
    };

    $('licwGroupsContainer').replaceChildren(
      ...LICW_GROUPS.map((g) => {
        const allOn = g.chars.every((c) => active.has(c));
        const btn = el(
          'button',
          `flex items-center justify-between px-2.5 py-1.5 rounded-lg border text-xs transition ${
            allOn
              ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
              : 'border-emerald-500/30 bg-black/30 text-emerald-400/70'
          }`,
          [
            el('span', 'font-bold', [g.label]),
            el('span', 'text-[10px] opacity-80', [
              g.chars.slice(0, 5).join(',') + (g.chars.length > 5 ? '…' : ''),
            ]),
          ],
        );
        btn.addEventListener('click', () => {
          const next = new Set(active);
          g.chars.forEach((c) => (allOn ? next.delete(c) : next.add(c)));
          setActive(next);
        });
        return btn;
      }),
    );

    $('charToggleGrid').replaceChildren(
      ...ALL_CHARS.map((ch) => {
        const on = active.has(ch);
        const btn = el(
          'button',
          `px-2 py-1 rounded text-xs font-bold border transition ${
            on
              ? 'border-amber-400 bg-amber-500/25 text-amber-200'
              : 'border-emerald-500/20 bg-black/40 text-emerald-500/50'
          }`,
          [ch],
        );
        btn.addEventListener('click', () => {
          const next = new Set(active);
          if (on && next.size > 1) next.delete(ch);
          else next.add(ch);
          setActive(next);
        });
        return btn;
      }),
    );
    $('activeCharCount').textContent = `${s.activeChars.length} selected`;
    updateLenHint();
  };
  renderChars();
  syncLen();

  $('btnStartGame').addEventListener('click', h.onStart);
  $('btnOpenCheatSheet').addEventListener('click', h.onCheatSheet);
}

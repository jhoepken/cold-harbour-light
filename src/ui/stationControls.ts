import { ALL_CHARS, LICW_GROUPS, PRESETS, type PresetId } from '../cw/licw';
import { wordsForPool, type TargetKind } from '../cw/drills';
import { formatClock, type GameMode, type LevelEnd } from '../game/session';
import { normalizeCallSign, type Settings } from '../settings/settings';
import { $, el, keyLabel, show } from './dom';

const KBD = 'px-1 bg-slate-800 rounded text-amber-200';

const MODE_DESC: Record<GameMode, string> = {
  SEND: `Vessels are drifting through the storm toward the rocks. Key their callsign on the brass iambic paddles (<kbd class="${KBD}">Z</kbd>/<kbd class="${KBD}">X</kbd>, <kbd class="${KBD}">←</kbd>/<kbd class="${KBD}">→</kbd> or your USB paddle). <kbd class="${KBD}">Space</kbd> clears the buffer, <kbd class="${KBD}">Enter</kbd> is a straight key.`,
  RECEIVE: `Vessels signal their callsign with their mast lamp and CW audio. Copy it and <strong class="text-cyan-300">type each letter</strong> before they reach the rocks. <kbd class="${KBD}">Tab</kbd> replays.`,
  MIXED: `Vessels alternate between <strong class="text-amber-300">SEND</strong> (key their callsign) and <strong class="text-cyan-300">RECEIVE</strong> (copy their lamp &amp; audio, then type).`,
};

const ACTIVE = 'btn-brass-active';

export interface StationHandlers {
  /** Called after any setting changed; `s` is the same mutable settings object. */
  onChange(s: Settings): void;
}

export interface StationControls {
  /** Lock settings that only apply to the next watch while a watch is running. */
  setWatchActive(active: boolean): void;
  /** Re-sync controls changed from elsewhere (e.g. HUD toggles). */
  refresh(): void;
}

function selectButton(selector: string, attr: string, value: string): void {
  document.querySelectorAll<HTMLElement>(selector).forEach((b) => {
    b.classList.toggle(ACTIVE, b.dataset[attr] === value);
  });
}

function range(id: string): HTMLInputElement {
  return $<HTMLInputElement>(id);
}

export function initStationControls(s: Settings, h: StationHandlers): StationControls {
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

  // Mode (desk) + overlay description
  const applyMode = () => {
    selectButton('.mode-btn', 'mode', s.mode);
    $('modeDesc').innerHTML = MODE_DESC[s.mode];
  };
  document.querySelectorAll<HTMLElement>('.mode-btn').forEach((b) =>
    b.addEventListener('click', () => {
      s.mode = b.dataset.mode as GameMode;
      applyMode();
      changed();
    }),
  );
  applyMode();

  // Vessel callsign format
  document.querySelectorAll<HTMLElement>('.target-btn').forEach((b) =>
    b.addEventListener('click', () => {
      s.targetKind = b.dataset.target as TargetKind;
      selectButton('.target-btn', 'target', s.targetKind);
      updateLenHint();
      changed();
    }),
  );
  selectButton('.target-btn', 'target', s.targetKind);

  // Characters per vessel: moving one slider past the other drags it along.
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
      $('targetLenHint').textContent = `Each vessel signs with ${len} random character(s).`;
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

  // Timing (desk)
  const charWpm = range('inpCharWpm');
  const effWpm = range('inpEffWpm');
  const syncWpm = () => {
    charWpm.value = String(s.charWpm);
    effWpm.value = String(s.effWpm);
    $('valCharWpm').textContent = String(s.charWpm);
    $('valEffWpm').textContent = String(s.effWpm);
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

  // Watch timer
  const applyLevelEnd = () => {
    selectButton('.levelend-btn', 'levelend', s.levelEnd);
    $('levelEndDesc').textContent =
      s.levelSeconds === 0
        ? 'No timer: the watch lasts until the beacon goes dark.'
        : s.levelEnd === 'STOP'
          ? 'When the timer runs out, the watch ends with the log.'
          : 'When the timer runs out, the harbour clears and the next LICW triplet is added to your active characters.';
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

  // Hints
  const hints = $<HTMLInputElement>('chkShowHints');
  hints.addEventListener('change', () => {
    s.showMorseHints = hints.checked;
    changed();
  });

  // Paddle panel: reverse, iambic mode, bindings
  const reverse = $('btnReversePaddle');
  const iambic = $('btnIambicMode');
  reverse.addEventListener('click', () => {
    s.reversePaddle = !s.reversePaddle;
    refresh();
    changed();
  });
  iambic.addEventListener('click', () => {
    s.iambicMode = s.iambicMode === 'B' ? 'A' : 'B';
    refresh();
    changed();
  });

  let binding: 'dit' | 'dah' | null = null;
  const bindLabels = () => {
    $('bindDitLabel').textContent = binding === 'dit' ? 'PRESS KEY…' : keyLabel(s.ditKey);
    $('bindDahLabel').textContent = binding === 'dah' ? 'PRESS KEY…' : keyLabel(s.dahKey);
    $('lblDitKey').textContent = `[${keyLabel(s.ditKey)} / ←]`;
    $('lblDahKey').textContent = `[${keyLabel(s.dahKey)} / →]`;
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

  // Character sets: presets + clipboard on the desk, LICW groups in settings
  document.querySelectorAll<HTMLElement>('.preset-btn').forEach((b) =>
    b.addEventListener('click', () => {
      s.activeChars = [...PRESETS[b.dataset.preset as PresetId].chars];
      renderChars();
      changed();
    }),
  );
  $('btnToggleChars').addEventListener('click', () => {
    const grid = $('charToggleGrid');
    grid.classList.toggle('hidden');
    $('btnToggleChars').textContent = grid.classList.contains('hidden')
      ? 'CLIPBOARD ▸'
      : 'CLIPBOARD ▾';
  });

  function renderChars(): void {
    const active = new Set(s.activeChars);
    const setActive = (next: Set<string>) => {
      if (next.size === 0) next.add('E');
      s.activeChars = ALL_CHARS.filter((c) => next.has(c));
      renderChars();
      changed();
    };

    document.querySelectorAll<HTMLElement>('.preset-btn').forEach((b) => {
      const chars = PRESETS[b.dataset.preset as PresetId].chars;
      b.classList.toggle(ACTIVE, chars.length === active.size && chars.every((c) => active.has(c)));
    });

    $('licwGroupsContainer').replaceChildren(
      ...LICW_GROUPS.map((g) => {
        const allOn = g.chars.every((c) => active.has(c));
        const btn = el(
          'button',
          `btn-brass flex items-center justify-between px-2 py-1 rounded-lg text-[11px] ${allOn ? ACTIVE : ''}`,
          [
            el('span', 'font-bold', [g.label]),
            el('span', 'text-[10px] opacity-80', [
              g.chars.slice(0, 4).join(',') + (g.chars.length > 4 ? '…' : ''),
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
          `px-1.5 py-0.5 rounded text-[10px] font-bold border transition ${
            on
              ? 'bg-amber-500/30 border-amber-400 text-amber-200'
              : 'bg-slate-900/60 border-slate-700 text-slate-500 hover:text-slate-300'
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
    $('activeCharCount').textContent = String(s.activeChars.length);
    updateLenHint();
  }

  function refresh(): void {
    renderChars();
    hints.checked = s.showMorseHints;
    reverse.textContent = `REV: ${s.reversePaddle ? 'ON' : 'OFF'}`;
    reverse.classList.toggle('bg-amber-500/25', s.reversePaddle);
    iambic.textContent = `MODE ${s.iambicMode}`;
    bindLabels();
  }

  renderChars();
  syncLen();
  refresh();

  return {
    refresh,
    setWatchActive(active: boolean) {
      for (const id of ['modeButtons', 'charControls']) {
        const node = $(id);
        node.classList.toggle('locked-control', active);
        node.title = active ? 'Applies to the next watch' : '';
      }
    },
  };
}

export function openSettings(): void {
  show($('settingsModal'), true, 'flex');
}

export function closeSettings(): void {
  show($('settingsModal'), false, 'flex');
}

export function isSettingsOpen(): boolean {
  return !$('settingsModal').classList.contains('hidden');
}

import './styles.css';
import { AudioEngine } from './audio/audio';
import { playSfx, type SfxType } from './audio/sfx';
import { SendBuffer } from './cw/decoder';
import { mulberry32 } from './cw/drills';
import { IambicKeyer, StraightKey, type KeyerEvent, type Paddle } from './cw/keyer';
import { tokensToToneSchedule } from './cw/schedule';
import { parisTimings } from './cw/timing';
import { HarbourRenderer } from './game/canvas/harbourRenderer';
import { createEnemy, type Enemy } from './game/enemy';
import { Fx } from './game/fx';
import { startLoop } from './game/loop';
import { project } from './game/projection';
import type { Renderer } from './game/renderer';
import { Session, type SessionEvent } from './game/session';
import { attachKeyboard } from './input/keyboard';
import { attachPaddleButtons } from './input/pointer';
import { realScheduler } from './platform/scheduler';
import { loadSettings, saveSettings, type Settings } from './settings/settings';
import {
  setBuffer,
  setKeyLabels,
  setPaddleVisual,
  setReceiveActive,
  setReceiveBars,
  setStraightVisual,
} from './ui/bottomBar';
import { closeCheatSheet, isCheatSheetOpen, openCheatSheet } from './ui/cheatSheet';
import { renderDebrief } from './ui/debrief';
import { $, show } from './ui/dom';
import {
  hideLevelBanner,
  setHudToggles,
  showLevelBanner,
  updateClocks,
  updateHud,
  updateTargetPill,
} from './ui/hud';
import { Scope } from './ui/scope';
import {
  closeSettings,
  initStationControls,
  isSettingsOpen,
  openSettings,
} from './ui/stationControls';

type Screen = 'START' | 'PLAYING' | 'PAUSED' | 'GAMEOVER';

const AMBER = '#f5a623';
const AMBER_BRIGHT = '#ffd27d';
const CYAN = '#5ce1e6';
const DANGER = '#e85d5d';
const FOAM = '#cfe3ef';

const storage = (() => {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
})();

const settings: Settings = loadSettings(storage);
const audio = new AudioEngine();
const fx = new Fx();
let screen: Screen = 'START';
let session: Session | undefined;
let receiveShown = false;
let playback: { enemyId: number; cancel(): void } | undefined;

const timings = () => parisTimings(settings.charWpm, settings.effWpm);

/** Two idle vessels in the harbour behind the start overlay. */
const demoFleet: Enemy[] = (() => {
  const rng = mulberry32(7);
  const a = createEnemy(-1, { text: 'REA', tokens: ['R', 'E', 'A'] }, 'SEND', 1, 1, rng);
  const b = createEnemy(-2, { text: 'TIN', tokens: ['T', 'I', 'N'] }, 'RECEIVE', 1, 1, rng);
  Object.assign(a, { z: 0.35, laneX: -0.35 });
  Object.assign(b, { z: 0.12, laneX: 0.4 });
  return [a, b];
})();

// ---------------------------------------------------------------- CW input

const buffer = new SendBuffer({
  scheduler: realScheduler,
  gapMs: () => timings().dit * settings.gapDits,
  onChange: (code) => setBuffer(code, buffer.preview),
  onCommit: ({ decoded }) => {
    if (screen === 'PLAYING' && session) apply(session.answer(decoded, 'SEND'));
  },
});

function expectedSend() {
  const locked = session?.locked();
  return locked?.mode === 'SEND' ? locked.tokens[locked.tokenIndex] : undefined;
}

function onKeyerEvent(e: KeyerEvent): void {
  switch (e.type) {
    case 'toneOn':
      audio.toneOn();
      break;
    case 'toneOff':
      audio.toneOff();
      break;
    case 'element': {
      if (screen !== 'PLAYING') break;
      const r = buffer.append(e.el, expectedSend());
      if (r.kind === 'match') keyer.cancelPending();
      if (r.kind === 'match' && session) apply(session.answer(r.token, 'SEND'));
      break;
    }
    case 'idle':
      buffer.idle();
      break;
  }
}

const keyer = new IambicKeyer({
  mode: settings.iambicMode,
  reverse: settings.reversePaddle,
  timings,
  scheduler: realScheduler,
  emit: onKeyerEvent,
});
const straightKey = new StraightKey({ timings, scheduler: realScheduler, emit: onKeyerEvent });

function paddle(p: Paddle, down: boolean): void {
  if (down) {
    audio.init();
    buffer.activity();
    setPaddleVisual(keyer.press(p), true);
  } else {
    setPaddleVisual(keyer.release(p), false);
  }
}

function straight(down: boolean): void {
  if (down) {
    if (keyer.sending) return;
    audio.init();
    buffer.activity();
    straightKey.press();
    setStraightVisual(true);
  } else {
    straightKey.release();
    setStraightVisual(false);
  }
}

function releaseAll(): void {
  for (const p of ['dit', 'dah'] as const) {
    keyer.release(p);
    setPaddleVisual(p, false);
  }
  straightKey.release();
  setStraightVisual(false);
}

// ---------------------------------------------------------------- audio

function sfx(type: SfxType): void {
  const ctx = audio.context;
  if (ctx && !settings.sfxMuted) playSfx(ctx, type, settings.volume);
}

function playVessel(enemy: Enemy): void {
  playback?.cancel();
  const pb = audio.play(tokensToToneSchedule(enemy.tokens, timings()));
  const current = { enemyId: enemy.id, cancel: pb.cancel };
  playback = current;
  setReceiveBars(true);
  void pb.done.then(() => {
    if (playback === current) {
      playback = undefined;
      setReceiveBars(false);
    }
  });
}

function stopPlayback(enemyId?: number): void {
  if (!playback || (enemyId !== undefined && playback.enemyId !== enemyId)) return;
  playback.cancel();
}

function replay(): void {
  const locked = session?.locked();
  if (screen === 'PLAYING' && locked?.mode === 'RECEIVE') playVessel(locked);
}

// ---------------------------------------------------------------- game

const viewSize = () => {
  const c = $<HTMLCanvasElement>('oceanCanvas');
  return { w: c.clientWidth, h: c.clientHeight };
};

function vesselPos(enemy: Enemy) {
  const { w, h } = viewSize();
  return { ...project(enemy, w, h), w, h };
}

function apply(events: SessionEvent[]): void {
  if (!session || events.length === 0) return;
  for (const ev of events) {
    switch (ev.type) {
      case 'tokenHit': {
        const p = vesselPos(ev.enemy);
        const color = ev.enemy.mode === 'RECEIVE' ? CYAN : AMBER;
        fx.beam(p.w / 2, p.h, p.x, p.y - 20 * p.scale, color);
        fx.burst(p.x, p.y - 16 * p.scale, ev.enemy.mode === 'RECEIVE' ? CYAN : AMBER_BRIGHT, 10);
        sfx('hit');
        break;
      }
      case 'destroyed': {
        const p = vesselPos(ev.enemy);
        fx.burst(p.x, p.y - 16 * p.scale, ev.enemy.mode === 'RECEIVE' ? CYAN : AMBER_BRIGHT, 18);
        fx.depart(ev.enemy, p.x, p.y, p.scale, p.w);
        stopPlayback(ev.enemy.id);
        break;
      }
      case 'miss': {
        sfx('miss');
        fx.addShake(ev.reset ? 0.16 : 0.09);
        if (ev.reset) {
          const p = vesselPos(ev.enemy);
          fx.burst(p.x, p.y - 30 * p.scale, DANGER, 12);
        }
        break;
      }
      case 'levelUp':
        fx.clear();
        resetInput();
        showLevelBanner(ev.level, `${ev.label}: +${ev.added.join(' ')}`);
        break;
      case 'damage': {
        const p = vesselPos(ev.enemy);
        sfx('damage');
        fx.addShake(0.25);
        fx.burst(p.x, p.y, FOAM, 26, 120);
        fx.burst(p.x, p.y, DANGER, 10, 60);
        stopPlayback(ev.enemy.id);
        break;
      }
      case 'gameOver':
        endWatch();
        return;
      case 'spawned':
      case 'waveUp':
        break;
    }
  }
  updateHud(session, settings);
  syncLock();
}

/** Receive UI and lamp/audio for the locked vessel; plays its signal once. */
function syncLock(): void {
  const locked = screen === 'PLAYING' ? session?.locked() : undefined;
  const receive = locked?.mode === 'RECEIVE';
  if (receive !== receiveShown) {
    receiveShown = receive;
    setReceiveActive(receive);
  }
  updateTargetPill(locked, settings.showMorseHints);
  if (receive && locked && !locked.audioPlayed) {
    locked.audioPlayed = true;
    playVessel(locked);
  }
}

const WATCH_LABEL: Record<Screen, string> = {
  START: 'START WATCH',
  PLAYING: 'PAUSE WATCH',
  PAUSED: 'RESUME WATCH',
  GAMEOVER: 'NEW WATCH',
};

function showScreen(next: Screen): void {
  screen = next;
  show($('startScreen'), next === 'START', 'flex');
  show($('pauseScreen'), next === 'PAUSED', 'flex');
  show($('gameOverScreen'), next === 'GAMEOVER', 'flex');
  show($('hudStats'), next === 'PLAYING' || next === 'PAUSED');
  $('btnWatchToggle').textContent = WATCH_LABEL[next];
  controls.setWatchActive(next === 'PLAYING' || next === 'PAUSED');
  if (next !== 'PLAYING') updateTargetPill(undefined, false);
}

function resetInput(): void {
  keyer.reset();
  releaseAll();
  buffer.clear();
  stopPlayback();
  setReceiveBars(false);
  receiveShown = false;
  setReceiveActive(false);
}

function startWatch(): void {
  audio.init();
  audio.setFrequency(settings.toneHz);
  audio.setVolume(settings.volume);
  closeSettings();
  closeCheatSheet();
  session = new Session(
    {
      mode: settings.mode,
      targetKind: settings.targetKind,
      minChars: settings.minChars,
      maxChars: settings.maxChars,
      pool: [...settings.activeChars],
      enemySpeed: settings.enemySpeed,
      levelSeconds: settings.levelSeconds,
      levelEnd: settings.levelEnd,
    },
    Math.random,
  );
  fx.clear();
  resetInput();
  hideLevelBanner();
  (document.activeElement as HTMLElement | null)?.blur();
  showScreen('PLAYING');
  setHudToggles(settings);
  setKeyLabels(settings);
  updateHud(session, settings);
}

function pauseWatch(): void {
  if (screen !== 'PLAYING') return;
  resetInput();
  const locked = session?.locked();
  if (locked?.mode === 'RECEIVE') locked.audioPlayed = false; // replay on resume
  showScreen('PAUSED');
}

function resumeWatch(): void {
  if (screen !== 'PAUSED') return;
  closeSettings();
  closeCheatSheet();
  (document.activeElement as HTMLElement | null)?.blur();
  showScreen('PLAYING');
  syncLock();
}

function endWatch(early = false): void {
  resetInput();
  hideLevelBanner();
  showScreen('GAMEOVER');
  if (session) renderDebrief(session, settings.callSign, early);
}

function toHarbour(): void {
  resetInput();
  hideLevelBanner();
  session = undefined;
  fx.clear();
  showScreen('START');
}

function toggleWatch(): void {
  if (screen === 'PLAYING') pauseWatch();
  else if (screen === 'PAUSED') resumeWatch();
  else startWatch();
}

// ---------------------------------------------------------------- wiring

function onSettingsChange(s: Settings): void {
  saveSettings(storage, s);
  audio.setFrequency(s.toneHz);
  audio.setVolume(s.volume);
  keyer.mode = s.iambicMode;
  keyer.reverse = s.reversePaddle;
  setKeyLabels(s);
  setHudToggles(s);
  updateHud(session, s);
}

const controls = initStationControls(settings, { onChange: onSettingsChange });

const openStationSettings = () => {
  pauseWatch();
  openSettings();
};

$('btnStartGame').addEventListener('click', startWatch);
$('btnStartSettings').addEventListener('click', openStationSettings);
$('btnOpenSettings').addEventListener('click', openStationSettings);
$('btnCloseSettings').addEventListener('click', closeSettings);
$('btnWatchToggle').addEventListener('click', toggleWatch);
$('btnResume').addEventListener('click', resumeWatch);
$('btnEndWatch').addEventListener('click', () => endWatch(true));
$('btnRetry').addEventListener('click', startWatch);
$('btnBackToMenu').addEventListener('click', toHarbour);
$('btnOpenCheatSheet').addEventListener('click', () => openCheatSheet(settings.activeChars));
$('btnCheatSheetGame').addEventListener('click', () =>
  openCheatSheet(session?.pool ?? settings.activeChars),
);
$('btnCloseCheatSheet').addEventListener('click', closeCheatSheet);
$('btnReplayAudio').addEventListener('click', replay);
$('btnClearBuffer').addEventListener('click', () => buffer.clear());
$('btnHintToggle').addEventListener('click', () => {
  settings.showMorseHints = !settings.showMorseHints;
  controls.refresh();
  onSettingsChange(settings);
  syncLock();
});
$('btnMuteGame').addEventListener('click', () => {
  settings.sfxMuted = !settings.sfxMuted;
  onSettingsChange(settings);
});

// Keep focus off buttons so Space/Enter never re-click them while keying.
window.addEventListener('click', (e) => {
  if (e.target instanceof HTMLElement && !e.target.closest('input')) {
    e.target.closest('button')?.blur();
  }
});

attachPaddleButtons({ dit: $('btnDitPaddle'), dah: $('btnDahPaddle') }, paddle);
attachKeyboard({
  isPlaying: () => screen === 'PLAYING' && !isSettingsOpen(),
  bindings: () => ({ dit: settings.ditKey, dah: settings.dahKey }),
  receiveActive: () => session?.locked()?.mode === 'RECEIVE',
  paddle,
  straight,
  clearBuffer: () => buffer.clear(),
  replay,
  typed: (token) => session && apply(session.answer(token, 'RECEIVE')),
  escape: () => {
    if (isSettingsOpen()) closeSettings();
    else if (isCheatSheetOpen()) closeCheatSheet();
    else if (screen === 'PLAYING') pauseWatch();
    else if (screen === 'PAUSED') resumeWatch();
  },
  releaseAll,
});

const renderer: Renderer = new HarbourRenderer($<HTMLCanvasElement>('oceanCanvas'));
const scope = new Scope($<HTMLCanvasElement>('scopeCanvas'));
const resize = () => {
  const { w, h } = viewSize();
  renderer.resize(w, h, window.devicePixelRatio || 1);
  scope.resize();
};
new ResizeObserver(resize).observe($('oceanCanvas'));
new ResizeObserver(() => scope.resize()).observe($('scopeCanvas'));
resize();

setHudToggles(settings);
setKeyLabels(settings);
updateHud(undefined, settings);
showScreen('START');

startLoop((dt, now) => {
  if (screen === 'PLAYING' && session) {
    apply(session.update(dt));
    syncLock();
    if (screen === 'PLAYING') updateClocks(session);
  }
  fx.update(dt);
  const atSea = screen === 'PLAYING' || screen === 'PAUSED';
  renderer.render(
    {
      playing: true,
      enemies: atSea ? (session?.enemies ?? []) : screen === 'START' ? demoFleet : [],
      lockedId: atSea ? session?.locked()?.id : undefined,
      lampOnId: playback && audio.playbackToneOn ? playback.enemyId : undefined,
      beams: fx.beams,
      particles: fx.particles,
      departures: fx.departures,
      shake: fx.shake,
      showHints: settings.showMorseHints,
    },
    now,
    screen === 'PAUSED' ? 0 : dt,
  );
  scope.draw(audio.analyser);
});

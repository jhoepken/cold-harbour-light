import './styles.css';
import { AudioEngine } from './audio/audio';
import { playSfx, type SfxType } from './audio/sfx';
import { SendBuffer } from './cw/decoder';
import { IambicKeyer, StraightKey, type KeyerEvent, type Paddle } from './cw/keyer';
import { tokensToToneSchedule } from './cw/schedule';
import { parisTimings } from './cw/timing';
import { Canvas2DRenderer } from './game/canvas/renderer2d';
import type { Enemy } from './game/enemy';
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
} from './ui/bottomBar';
import { closeCheatSheet, openCheatSheet } from './ui/cheatSheet';
import { renderDebrief } from './ui/debrief';
import { $, show } from './ui/dom';
import { hideLevelBanner, setHudToggles, showLevelBanner, updateClocks, updateHud } from './ui/hud';
import { initStartScreen } from './ui/startScreen';

type Screen = 'START' | 'PLAYING' | 'GAMEOVER';

const GREEN = '#39ff88';
const CYAN = '#2de2e6';
const AMBER = '#ffb833';
const RED = '#ff3b5c';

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
    buffer.activity();
    straightKey.press();
  } else {
    straightKey.release();
  }
}

function releaseAll(): void {
  for (const p of ['dit', 'dah'] as const) {
    keyer.release(p);
    setPaddleVisual(p, false);
  }
  straightKey.release();
}

// ---------------------------------------------------------------- audio

function sfx(type: SfxType): void {
  const ctx = audio.context;
  if (ctx && !settings.sfxMuted) playSfx(ctx, type, settings.volume);
}

function playEnemy(enemy: Enemy): void {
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
  if (locked?.mode === 'RECEIVE') playEnemy(locked);
}

// ---------------------------------------------------------------- game

function screenPos(enemy: Enemy) {
  return project(enemy, window.innerWidth, window.innerHeight);
}

function apply(events: SessionEvent[]): void {
  if (!session || events.length === 0) return;
  for (const ev of events) {
    switch (ev.type) {
      case 'tokenHit': {
        const pos = screenPos(ev.enemy);
        const color = ev.enemy.mode === 'RECEIVE' ? CYAN : GREEN;
        fx.laser(window.innerWidth / 2, window.innerHeight - 60, pos.x, pos.y, color);
        if (ev.enemy.tokenIndex < ev.enemy.tokens.length) fx.burst(pos.x, pos.y, AMBER, 8);
        sfx('hit');
        break;
      }
      case 'destroyed': {
        const pos = screenPos(ev.enemy);
        fx.burst(pos.x, pos.y, ev.enemy.mode === 'RECEIVE' ? CYAN : GREEN, 22);
        fx.addShake(0.12);
        stopPlayback(ev.enemy.id);
        break;
      }
      case 'miss': {
        sfx('miss');
        fx.addShake(ev.reset ? 0.16 : 0.09);
        if (ev.reset) {
          const pos = screenPos(ev.enemy);
          fx.burst(pos.x, pos.y, RED, 14);
        }
        break;
      }
      case 'levelUp':
        fx.clear();
        resetInput();
        showLevelBanner(ev.level, `${ev.label}: +${ev.added.join(' ')}`);
        break;
      case 'damage':
        sfx('damage');
        fx.addShake(0.25);
        stopPlayback(ev.enemy.id);
        break;
      case 'gameOver':
        endGame();
        return;
      case 'spawned':
      case 'waveUp':
        break;
    }
  }
  updateHud(session, settings);
  syncLock();
}

/** Show receive UI for the locked target and play its signal once. */
function syncLock(): void {
  const locked = session?.locked();
  const receive = screen === 'PLAYING' && locked?.mode === 'RECEIVE';
  if (receive !== receiveShown) {
    receiveShown = receive;
    setReceiveActive(receive);
  }
  if (receive && locked && !locked.audioPlayed) {
    locked.audioPlayed = true;
    playEnemy(locked);
  }
}

function showScreen(next: Screen): void {
  screen = next;
  show($('startScreen'), next === 'START', 'flex');
  show($('gameOverScreen'), next === 'GAMEOVER', 'flex');
  show($('hud'), next === 'PLAYING', 'flex');
  show($('bottomControls'), next === 'PLAYING', 'flex');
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

function startGame(): void {
  audio.init();
  audio.setFrequency(settings.toneHz);
  audio.setVolume(settings.volume);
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
  (document.activeElement as HTMLElement | null)?.blur();
  showScreen('PLAYING');
  setHudToggles(settings);
  setKeyLabels(settings);
  updateHud(session, settings);
}

function endGame(): void {
  resetInput();
  hideLevelBanner();
  showScreen('GAMEOVER');
  if (session) renderDebrief(session, settings.callSign);
}

function returnToMenu(): void {
  resetInput();
  hideLevelBanner();
  session = undefined;
  showScreen('START');
}

// ---------------------------------------------------------------- wiring

function onSettingsChange(s: Settings): void {
  saveSettings(storage, s);
  audio.setFrequency(s.toneHz);
  audio.setVolume(s.volume);
  keyer.mode = s.iambicMode;
  keyer.reverse = s.reversePaddle;
}

initStartScreen(settings, {
  onChange: onSettingsChange,
  onStart: startGame,
  onCheatSheet: () => openCheatSheet(settings.activeChars),
});

$('btnRetry').addEventListener('click', startGame);
$('btnBackToMenu').addEventListener('click', returnToMenu);
$('btnPauseMenu').addEventListener('click', returnToMenu);
$('btnCheatSheetGame').addEventListener('click', () =>
  openCheatSheet(session?.pool ?? settings.activeChars),
);
$('btnCloseCheatSheet').addEventListener('click', closeCheatSheet);
$('btnReplayAudio').addEventListener('click', replay);
$('btnClearBuffer').addEventListener('click', () => buffer.clear());
$('btnHintToggle').addEventListener('click', () => {
  settings.showMorseHints = !settings.showMorseHints;
  $<HTMLInputElement>('chkShowHints').checked = settings.showMorseHints;
  setHudToggles(settings);
  onSettingsChange(settings);
});
$('btnMuteGame').addEventListener('click', () => {
  settings.sfxMuted = !settings.sfxMuted;
  setHudToggles(settings);
  onSettingsChange(settings);
});

// Keep focus off HUD buttons so Space/Enter never re-click them.
window.addEventListener('click', (e) => {
  if (screen === 'PLAYING' && e.target instanceof HTMLElement) e.target.closest('button')?.blur();
});

attachPaddleButtons({ dit: $('btnDitPaddle'), dah: $('btnDahPaddle') }, paddle);
attachKeyboard({
  isPlaying: () => screen === 'PLAYING',
  bindings: () => ({ dit: settings.ditKey, dah: settings.dahKey }),
  receiveActive: () => session?.locked()?.mode === 'RECEIVE',
  paddle,
  straight,
  clearBuffer: () => buffer.clear(),
  replay,
  typed: (token) => session && apply(session.answer(token, 'RECEIVE')),
  escape: closeCheatSheet,
  releaseAll,
});

const renderer: Renderer = new Canvas2DRenderer($<HTMLCanvasElement>('gameCanvas'));
// Canvas text only uses a web font once it is loaded; request it up front.
void document.fonts.load('bold 34px "Share Tech Mono"');
const resize = () =>
  renderer.resize(window.innerWidth, window.innerHeight, window.devicePixelRatio || 1);
window.addEventListener('resize', resize);
resize();

startLoop((dt, now) => {
  if (screen === 'PLAYING' && session) {
    apply(session.update(dt));
    syncLock();
    if (screen === 'PLAYING') updateClocks(session);
  }
  fx.update(dt);
  renderer.render(
    {
      playing: screen === 'PLAYING',
      enemies: session?.enemies ?? [],
      lockedId: session?.locked()?.id,
      lasers: fx.lasers,
      particles: fx.particles,
      shake: fx.shake,
      showHints: settings.showMorseHints,
      gridSpeed: settings.enemySpeed,
    },
    now,
  );
});

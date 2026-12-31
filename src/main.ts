import './styles.css';
import { AudioEngine } from './audio/audio';
import { playSfx, type SfxType } from './audio/sfx';
import { SendBuffer } from './cw/decoder';
import { mulberry32 } from './cw/drills';
import { IambicKeyer, StraightKey, type KeyerEvent, type Paddle } from './cw/keyer';
import { tokenEndsMs, tokensToToneSchedule } from './cw/schedule';
import { parisTimings } from './cw/timing';
import { HarbourRenderer } from './game/canvas/harbourRenderer';
import { createEnemy, type Enemy } from './game/enemy';
import { Fx } from './game/fx';
import { startLoop } from './game/loop';
import { project } from './game/projection';
import type { Renderer } from './game/renderer';
import { randomSeed } from './game/riftGenerator';
import { RiftSession } from './game/riftSession';
import { clampTier } from './game/riftTiers';
import { Session, type SessionConfig, type SessionEvent } from './game/session';
import { weightsFromStats } from './game/weakChars';
import {
  decodeShiftCode,
  encodeShiftCode,
  focusFromWeights,
  weightsFromFocus,
  type ShiftCodeData,
} from './game/shiftCode';
import { HARBOUR } from './game/weather';
import { BUFF_LABEL } from './game/canvas/harbourRenderer';
import {
  combinedStats,
  emptyStats,
  loadStats,
  recordAttempt,
  saveStats,
  type Skill,
} from './stats/charStats';
import {
  closeStatsPage,
  isStatsPageOpen,
  openStatsPage,
  renderStatsPage,
  type StatsView,
} from './ui/statsPage';
import { attachKeyboard } from './input/keyboard';
import { attachPaddleButtons } from './input/pointer';
import { realScheduler } from './platform/scheduler';
import { loadSettings, saveSettings, type GameType, type Settings } from './settings/settings';
import { backupFileName, makeBackup, parseBackup } from './settings/backup';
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
import { renderFamiliarityCard, showFamiliarityPanel } from './ui/familiarity';
import { speak, stopSpeaking } from './audio/voice';
import {
  FAMILIARITY_AFTER_VOICE_S,
  FAMILIARITY_CW_REPEATS,
  FAMILIARITY_THINK_S,
  familiarityOrder,
  newestGroup,
  spokenName,
} from './game/familiarity';
import {
  renderDrillPanel,
  renderDrillResult,
  renderReadinessHint,
  readinessPanel,
  showDrillPanel,
  showDrillResult,
  type DrillPanelOptions,
} from './ui/drill';
import { applyPass, PASS_OVERALL, PASS_PER_LETTER, ReadinessDrill } from './game/readiness';
import { accuracyOn, makeFocusDrill, weakLetters } from './game/focusDrill';
import type { Token } from './cw/morse';
import { $, show } from './ui/dom';
import {
  hideLevelBanner,
  setHudToggles,
  showLevelBanner,
  updateClocks,
  updateHud,
  updateShiftPanel,
  updateTargetPill,
} from './ui/hud';
import { Scope } from './ui/scope';
import {
  closeSettings,
  initStationControls,
  isSettingsOpen,
  openSettings,
} from './ui/stationControls';

type Screen = 'START' | 'PLAYING' | 'PAUSED' | 'GAMEOVER' | 'DRILL' | 'DRILLDONE' | 'FAMILIAR';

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
let stats = loadStats(storage);
const statsView: StatsView = { filter: 'both', sort: 'worst' };
/** The Storm Shift being (or last) played, and the next tier's after a clear, as code data. */
let shiftData: ShiftCodeData | undefined;
let nextShiftData: ShiftCodeData | undefined;
const audio = new AudioEngine();
const fx = new Fx();
let screen: Screen = 'START';
let session: Session | undefined;
let receiveShown = false;
let playback: { enemyId: number; cancel(): void } | undefined;

const timings = () => parisTimings(settings.charWpm, settings.effWpm);
const shift = () => (session instanceof RiftSession ? session : undefined);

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
    if (sendDrill()) drillAnswer(decoded);
    else if (screen === 'PLAYING' && session) apply(session.answer(decoded, 'SEND'));
  },
});

function expectedSend() {
  if (sendDrill()) return drill?.expected();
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
      if (screen !== 'PLAYING' && !sendDrill()) break;
      const r = buffer.append(e.el, expectedSend());
      if (r.kind === 'match') keyer.cancelPending();
      if (r.kind === 'match' && sendDrill()) drillAnswer(r.token);
      else if (r.kind === 'match' && session) apply(session.answer(r.token, 'SEND'));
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

/** While CW is being received, effects would mask it: hit/miss are silent, damage is ducked. */
const SFX_DUCK_DURING_CW = 0.15;

function sfx(type: SfxType): void {
  const ctx = audio.context;
  if (!ctx || settings.sfxMuted) return;
  if (audio.playing) {
    if (type !== 'damage') return;
    playSfx(ctx, type, settings.volume * SFX_DUCK_DURING_CW);
    return;
  }
  playSfx(ctx, type, settings.volume);
}

function playVessel(enemy: Enemy): void {
  playTokens(enemy.id, enemy.tokens);
}

/** Transmit `tokens` for target `id`, at least a word gap after the previous call. */
function playTokens(id: number, tokens: readonly Token[]): void {
  playback?.cancel();
  const t = timings();
  const pb = audio.play(tokensToToneSchedule(tokens, t), t.wordGap);
  const current = { enemyId: id, cancel: pb.cancel };
  playback = current;
  callTiming = { id, startS: pb.startS, endsMs: tokenEndsMs(tokens, t) };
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

/** Player-requested replay (Tab / REPLAY): costs points and gives later letters half credit. */
function replay(): void {
  const tx = session?.transmitter();
  if (screen !== 'PLAYING' || !session || !tx) return;
  apply(session.replay(tx));
  playVessel(tx);
}

/** Replay the current drill group (copy drills only); later letters get half credit. */
function replayDrill(): void {
  if (!drill || screen !== 'DRILL' || drillMode.skill !== 'copy') return;
  drill.replay();
  renderDrillPanel(drill, drillMode.panel);
  showReplayToast('half credit for this group');
  playDrillGroup();
}

let toastTimer: number | undefined;
function showReplayToast(text: string): void {
  const t = $('replayToast');
  t.textContent = `REPLAY • ${text}`;
  show(t, true);
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => show(t, false), 1400);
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
        track(ev.token, ev.source, true, undefined, ev.enemy.id, ev.index, ev.credit);
        const p = vesselPos(ev.enemy);
        const color = ev.enemy.mode === 'RECEIVE' ? CYAN : AMBER;
        fx.beam(p.w / 2, p.h, p.x, p.y - 20 * p.scale, color);
        fx.burst(p.x, p.y - 16 * p.scale, ev.enemy.mode === 'RECEIVE' ? CYAN : AMBER_BRIGHT, 10);
        // Last letter copied: its transmission ends now, so the hit sound can't mask it.
        if (ev.enemy.tokenIndex >= ev.enemy.tokens.length) stopPlayback(ev.enemy.id);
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
        track(ev.expected, ev.source, false, ev.given, ev.enemy.id, ev.index);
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
      case 'guardian':
        // The guardian queues for the audio channel like any vessel; don't cut off the caller.
        showLevelBanner('GUARDIAN', `${ev.enemy.tokens.length}-character callsign inbound`);
        break;
      case 'phase':
        // Copy phase done: the guardian released the channel, so end its call.
        stopPlayback(ev.enemy.id);
        showLevelBanner('COPIED', 'Now key the guardian callsign back');
        sfx('hit');
        break;
      case 'buff':
        showLevelBanner(BUFF_LABEL[ev.buff], ev.seconds > 0 ? `${ev.seconds} s` : '+1 beacon');
        break;
      case 'expired': {
        const p = vesselPos(ev.enemy);
        fx.burst(p.x, p.y, FOAM, 8, 20);
        break;
      }
      case 'gameOver':
        endWatch();
        return;
      case 'replay':
        showReplayToast(
          `${ev.penalty > 0 ? `−${ev.penalty} pts • ` : ''}half credit${shift() ? ' & half progress' : ''}`,
        );
        break;
      case 'spawned':
      case 'waveUp':
      case 'progress':
        break;
    }
  }
  updateHud(session, settings);
  syncLock();
}

/** Receive UI and lamp/audio for the locked vessel; plays its signal once. */
function syncLock(): void {
  const playing = screen === 'PLAYING';
  const locked = playing ? session?.locked() : undefined;
  const tx = playing ? session?.transmitter() : undefined;
  const receive = locked?.mode === 'RECEIVE';
  if (receive !== receiveShown) {
    receiveShown = receive;
    setReceiveActive(receive);
  }
  updateTargetPill(locked, settings.showMorseHints);
  if (locked?.mode === 'SEND') {
    const index = locked.tokenIndex;
    if (!sendSince || sendSince.id !== locked.id || sendSince.index !== index) {
      sendSince = { id: locked.id, index, at: performance.now() };
    }
  } else sendSince = undefined;
  // One transmitter at a time: its audio plays once when it gets the channel.
  if (tx && !tx.audioPlayed) {
    tx.audioPlayed = true;
    playVessel(tx);
  }
}

const WATCH_LABEL: Record<Screen, string> = {
  START: 'START WATCH',
  PLAYING: 'PAUSE WATCH',
  PAUSED: 'RESUME WATCH',
  GAMEOVER: 'NEW WATCH',
  DRILL: 'END CHECK',
  DRILLDONE: 'START WATCH',
  FAMILIAR: 'END LESSON',
};

function showScreen(next: Screen): void {
  screen = next;
  show($('startScreen'), next === 'START', 'flex');
  show($('pauseScreen'), next === 'PAUSED', 'flex');
  show($('gameOverScreen'), next === 'GAMEOVER', 'flex');
  show($('hudStats'), next === 'PLAYING' || next === 'PAUSED');
  showDrillPanel(next === 'DRILL');
  showFamiliarityPanel(next === 'FAMILIAR');
  showDrillResult(next === 'DRILLDONE');
  $('btnWatchToggle').textContent = WATCH_LABEL[next];
  controls.setWatchActive(
    next === 'PLAYING' || next === 'PAUSED' || next === 'DRILL' || next === 'FAMILIAR',
  );
  renderReadinessHint(settings.activeChars);
  renderWeakButtons();
  if (next !== 'PLAYING') updateTargetPill(undefined, false);
  updateShiftPanel(
    next === 'PLAYING' || next === 'PAUSED' ? shift() : undefined,
    shiftData && encodeShiftCode(shiftData),
  );
  renderTierPicker();
}

function renderTierPicker(): void {
  $('valRiftTier').textContent = String(settings.riftTier);
  $('valRiftBest').textContent = String(settings.riftBest);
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

/** A fresh shift (new seed) at `tier`, from the current settings and weak-character focus. */
function newShiftData(tier: number, base?: ShiftCodeData): ShiftCodeData {
  const chars = base?.chars ?? [...settings.activeChars];
  return {
    seed: randomSeed(),
    tier: clampTier(tier),
    mode: base?.mode ?? settings.mode,
    targetKind: base?.targetKind ?? settings.targetKind,
    chars,
    focus: focusFromWeights(weightsFromStats(combinedStats(stats)), chars),
  };
}

function startWatch(type: GameType = settings.gameType, data?: ShiftCodeData): void {
  audio.init();
  audio.setFrequency(settings.toneHz);
  audio.setVolume(settings.volume);
  closeSettings();
  closeCheatSheet();
  settings.gameType = type;
  saveSettings(storage, settings);
  const config: SessionConfig = {
    mode: settings.mode,
    targetKind: settings.targetKind,
    minChars: settings.minChars,
    maxChars: settings.maxChars,
    pool: [...settings.activeChars],
    enemySpeed: settings.enemySpeed,
    levelSeconds: settings.levelSeconds,
    levelEnd: settings.levelEnd,
  };
  drill = undefined;
  if (lesson) lesson.run++;
  lesson = undefined;
  stopSpeaking();
  if (type === 'SHIFT') {
    const d = (shiftData = data ?? newShiftData(settings.riftTier));
    nextShiftData = undefined;
    // Like a 90s password, a code grants access to its tier.
    settings.riftBest = Math.max(settings.riftBest, d.tier);
    saveSettings(storage, settings);
    session = new RiftSession(
      { ...config, mode: d.mode, targetKind: d.targetKind, pool: [...d.chars] },
      {
        seed: d.seed,
        stormTier: d.tier,
        enabledChars: d.chars,
        weakCharWeights: weightsFromFocus(d.focus),
        charWpm: settings.charWpm,
        effWpm: settings.effWpm,
        mode: d.mode,
        targetKind: d.targetKind,
      },
      Math.random,
    );
  } else {
    session = new Session(config, Math.random);
  }
  fx.clear();
  resetInput();
  hideLevelBanner();
  (document.activeElement as HTMLElement | null)?.blur();
  showScreen('PLAYING');
  setHudToggles(settings);
  setKeyLabels(settings);
  updateHud(session, settings);
  renderAudioStatus();
}

function pauseWatch(): void {
  if (screen !== 'PLAYING') return;
  resetInput();
  const tx = session?.transmitter();
  if (tx) tx.audioPlayed = false; // replay on resume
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
  if (!session) return showScreen('GAMEOVER');

  const s = shift();
  let unlocked: number | undefined;
  if (s && !early && s.certified) {
    unlocked = clampTier(s.tier + 1);
    settings.riftBest = Math.max(settings.riftBest, unlocked);
    settings.riftTier = unlocked;
    saveSettings(storage, settings);
    nextShiftData = shiftData && newShiftData(unlocked, shiftData);
  }
  showScreen('GAMEOVER');
  renderDebrief(
    session,
    settings.callSign,
    early,
    s && {
      tier: s.tier,
      biome: s.plan.biome.name,
      seed: s.plan.seed,
      progress: s.progress,
      unlocked,
      uncertified: !early && s.endReason === 'shiftCleared' && !s.certified,
      code: shiftData && encodeShiftCode(shiftData),
      nextCode: nextShiftData && encodeShiftCode(nextShiftData),
    },
  );
  const cleared = unlocked !== undefined;
  $('btnRetry').textContent = !s ? 'NEW WATCH' : cleared ? `NEXT TIER (${unlocked})` : 'RETRY TIER';
  show($('btnRetryTier'), cleared);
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
  else if (screen === 'DRILL') abandonDrill();
  else if (screen === 'FAMILIAR') stopFamiliarity();
  else startWatch(settings.gameType);
}

// ---------------------------------------------------------------- familiarity lesson

/** Playback id for lesson cards (never a vessel id). */
const FAMILIAR_ID = -200;

interface Lesson {
  label: string;
  letters: Token[];
  cards: Token[];
  index: number;
  paused: boolean;
  /** Bumped to cancel the running card sequence. */
  run: number;
}
let lesson: Lesson | undefined;

const wait = (s: number) => new Promise<void>((r) => window.setTimeout(r, s * 1000));

/** Send one card in CW at the character speed (no Farnsworth stretch, as in LICW familiarity). */
function playCard(token: Token): Promise<void> {
  playback?.cancel();
  const t = parisTimings(settings.charWpm, settings.charWpm);
  const pb = audio.play(tokensToToneSchedule([token], t), t.wordGap);
  const current = { enemyId: FAMILIAR_ID, cancel: pb.cancel };
  playback = current;
  return pb.done.then(() => {
    if (playback === current) playback = undefined;
  });
}

function renderLesson(phase: string): void {
  if (!lesson) return;
  renderFamiliarityCard(
    lesson.label,
    lesson.cards[lesson.index],
    lesson.index,
    lesson.cards.length,
    phase,
    lesson.paused,
  );
}

async function runLesson(run: number): Promise<void> {
  const live = () => lesson !== undefined && lesson.run === run && !lesson.paused;
  while (live() && lesson!.index < lesson!.cards.length) {
    const card = lesson!.cards[lesson!.index]!;
    if (settings.familiarityVoice) {
      renderLesson('listen…');
      await speak(spokenName(card), settings.volume);
      if (!live()) return;
      await wait(FAMILIARITY_AFTER_VOICE_S);
    }
    for (let i = 0; i < FAMILIARITY_CW_REPEATS; i++) {
      if (!live()) return;
      renderLesson(`CW ${i + 1}/${FAMILIARITY_CW_REPEATS}`);
      await playCard(card);
    }
    if (!live()) return;
    renderLesson('');
    await wait(FAMILIARITY_THINK_S);
    if (!live()) return;
    lesson!.index++;
  }
  if (live()) renderLesson('');
}

/** Cancel whatever the lesson is doing and (unless paused) restart at the current card. */
function restartLesson(): void {
  if (!lesson) return;
  lesson.run++;
  stopSpeaking();
  stopPlayback(FAMILIAR_ID);
  renderLesson(lesson.paused ? 'paused' : '');
  if (!lesson.paused) void runLesson(lesson.run);
}

function startFamiliarity(label: string, letters: readonly Token[]): void {
  audio.init();
  audio.setFrequency(settings.toneHz);
  audio.setVolume(settings.volume);
  closeSettings();
  closeCheatSheet();
  session = undefined;
  drill = undefined;
  fx.clear();
  resetInput();
  hideLevelBanner();
  (document.activeElement as HTMLElement | null)?.blur();
  lesson = {
    label,
    letters: [...letters],
    cards: familiarityOrder(letters),
    index: 0,
    paused: false,
    run: 0,
  };
  $<HTMLInputElement>('chkFamVoice').checked = settings.familiarityVoice;
  showScreen('FAMILIAR');
  restartLesson();
}

function stopFamiliarity(): void {
  if (lesson) lesson.run++;
  lesson = undefined;
  stopSpeaking();
  resetInput();
  showScreen('START');
}

// ---------------------------------------------------------------- readiness check

/** Playback id for drill groups (never a vessel id). */
const DRILL_ID = -100;
let drill: ReadinessDrill | undefined;

/** What the running drill is: the readiness check, or weak-letter practice for a skill. */
interface DrillMode {
  kind: 'readiness' | 'weak';
  skill: Skill;
  weak: Token[];
  /** Accuracy on the weak letters before the practice (from the stats). */
  before?: number;
  panel: DrillPanelOptions;
}
let drillMode: DrillMode = {
  kind: 'readiness',
  skill: 'copy',
  weak: [],
  panel: readinessPanel([]),
};

const sendDrill = () => screen === 'DRILL' && drillMode.skill === 'send';

/** Letter id for send response times within a drill (group * 10 + position). */
const drillLetterId = (d: ReadinessDrill) => d.position * 10 + d.marks.length;

function startDrill(): void {
  drillMode = {
    kind: 'readiness',
    skill: 'copy',
    weak: [],
    panel: readinessPanel(settings.activeChars),
  };
  beginDrill(new ReadinessDrill(settings.activeChars, Math.random));
}

function startWeakPractice(skill: Skill): void {
  const weak = weakLetters(stats, skill, settings.activeChars);
  if (weak.length === 0) return;
  const others = settings.activeChars.filter((c) => !weak.includes(c));
  const groups = makeFocusDrill(weak, others, Math.random);
  drillMode = {
    kind: 'weak',
    skill,
    weak,
    before: accuracyOn(stats, skill, weak),
    panel: {
      title: `WEAK LETTERS • ${skill === 'copy' ? 'COPY' : 'SEND'}`,
      hint:
        skill === 'copy'
          ? 'Copy the group and type its 3 letters • [Tab] replay • [Esc] abandon'
          : 'Key the 3 letters shown with your paddle • [Space] clear • [Esc] abandon',
      footer: `Practising: ${weak.join(' ')}`,
      reveal: skill === 'send',
    },
  };
  closeStatsPage();
  beginDrill(new ReadinessDrill([], Math.random, groups.length, groups));
}

function beginDrill(d: ReadinessDrill): void {
  audio.init();
  audio.setFrequency(settings.toneHz);
  audio.setVolume(settings.volume);
  closeSettings();
  closeCheatSheet();
  session = undefined;
  fx.clear();
  resetInput();
  hideLevelBanner();
  (document.activeElement as HTMLElement | null)?.blur();
  if (lesson) lesson.run++;
  lesson = undefined;
  stopSpeaking();
  drill = d;
  showScreen('DRILL');
  const copy = drillMode.skill === 'copy';
  setReceiveActive(copy);
  $('scopeModeBadge').textContent = copy ? 'RECEIVE DRILL' : 'SEND DRILL';
  renderDrillPanel(drill, drillMode.panel);
  armDrillSend();
  playDrillGroup();
}

/** Send practice: start the response-time clock for the letter now due. */
function armDrillSend(): void {
  if (drill && drillMode.skill === 'send' && !drill.done) {
    sendSince = { id: DRILL_ID, index: drillLetterId(drill), at: performance.now() };
  }
}

function playDrillGroup(): void {
  const group = drill?.current;
  if (screen === 'DRILL' && drillMode.skill === 'copy' && group) playTokens(DRILL_ID, group);
}

function drillAnswer(token: Token | undefined): void {
  if (!drill || screen !== 'DRILL') return;
  const copy = drillMode.skill === 'copy';
  // copy: position in the sounded group (call timing); send: letter id (send clock)
  const index = copy ? drill.marks.length : drillLetterId(drill);
  const res = drill.answer(token);
  if (!res) return;
  track(res.expected, copy ? 'RECEIVE' : 'SEND', res.correct, token, DRILL_ID, index, res.credit);
  renderDrillPanel(drill, drillMode.panel);
  armDrillSend();
  if (!res.groupDone) return;
  stopPlayback(DRILL_ID);
  sfx(res.correct ? 'hit' : 'miss');
  if (res.done) finishDrill();
  else playDrillGroup(); // starts a word gap after the previous group ended
}

function finishDrill(): void {
  if (!drill) return;
  resetInput();
  const result = drill.result();
  if (drillMode.kind === 'weak') return finishWeakPractice(drill, result);
  let outcome: string;
  if (result.pass) {
    const passed = applyPass(settings);
    if (passed) {
      Object.assign(settings, passed.next);
      saveSettings(storage, settings);
      controls.refresh();
      // Old shifts (NEXT/RETRY TIER) carry the old letter set; start fresh from tier 1.
      shiftData = undefined;
      nextShiftData = undefined;
      outcome =
        `${passed.label} added: ${passed.added.join(' ')} — now ${passed.next.activeChars.length} letters. ` +
        'Storm Shift restarts at tier 1.';
    } else {
      outcome = 'All LICW groups are already active — nothing left to add.';
    }
  } else {
    const parts = [
      `Needs ${PASS_OVERALL * 100} % overall and ${PASS_PER_LETTER * 100} % on every letter.`,
    ];
    if (result.weak.length > 0) parts.push(`Practise: ${result.weak.join(' ')}`);
    outcome = parts.join(' ');
  }
  showScreen('DRILLDONE');
  renderDrillResult(drill, result, outcome);
  $('btnDrillRetry').textContent = 'CHECK AGAIN';
  show($('btnDrillFamiliarity'), result.pass && outcome.includes('added'));
}

function finishWeakPractice(d: ReadinessDrill, result: ReturnType<ReadinessDrill['result']>): void {
  const { weak, skill, before } = drillMode;
  let hits = 0;
  let total = 0;
  for (const t of weak) {
    hits += d.stats[t]?.hits ?? 0;
    total += (d.stats[t]?.hits ?? 0) + (d.stats[t]?.misses ?? 0);
  }
  const p = (x: number | undefined) => (x === undefined ? '—' : `${Math.round(x * 100)} %`);
  const now = accuracyOn(stats, skill, weak);
  const outcome =
    `${weak.join(' ')} in this practice: ${p(total > 0 ? hits / total : undefined)}. ` +
    `Overall ${skill} accuracy on them: ${p(before)} → ${p(now)}.`;
  showScreen('DRILLDONE');
  renderDrillResult(d, result, outcome, {
    title: 'PRACTICE COMPLETE',
    subtitle: `WEAK LETTERS • ${skill.toUpperCase()}`,
    good: total > 0 && hits / total >= 0.9,
  });
  show($('btnDrillFamiliarity'), false);
  $('btnDrillRetry').textContent = 'PRACTISE AGAIN';
}

function abandonDrill(): void {
  resetInput();
  drill = undefined;
  showScreen('START');
  updateHud(undefined, settings);
}

function loadShiftCode(): void {
  const input = $<HTMLInputElement>('inpShiftCode');
  const data = decodeShiftCode(input.value);
  const err = $('codeError');
  if (!data) {
    err.textContent = input.value.trim()
      ? 'Unknown code — check for typos.'
      : 'Enter a shift code.';
    return;
  }
  err.textContent = '';
  input.value = '';
  startWatch('SHIFT', data);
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
  renderAudioStatus();
  renderReadinessHint(s.activeChars);
}

const controls = initStationControls(settings, { onChange: onSettingsChange });

// ---------------------------------------------------------------- audio health

function renderAudioStatus(): void {
  const running = audio.running;
  const started = audio.context !== undefined;
  const ctx = audio.context;
  $('audioDetails').textContent = ctx
    ? `Engine: ${ctx.state} • ${ctx.sampleRate} Hz • output latency ${Math.round(
        ((ctx as AudioContext & { outputLatency?: number }).outputLatency ?? ctx.baseLatency) *
          1000,
      )} ms`
    : '';
  const status = $('audioStatus');
  status.textContent = !started
    ? 'Audio not started'
    : running
      ? 'Audio on'
      : 'Audio paused by the browser';
  status.className = `text-[11px] ${!started ? 'text-slate-400' : running ? 'text-emerald-300' : 'text-rose-300'}`;
  const scope = $('scopeStatus');
  scope.classList.toggle('text-rose-300', started && !running);
  scope.textContent =
    started && !running
      ? 'AUDIO OFF • PRESS ANY KEY OR CLICK TO ENABLE'
      : `${settings.toneHz} Hz • ${settings.charWpm}/${settings.effWpm} WPM`;
}
audio.onStateChange = renderAudioStatus;

// Browsers may suspend/interrupt audio (other tabs/apps, device changes): resume on any gesture.
for (const ev of ['pointerdown', 'keydown'] as const) {
  window.addEventListener(ev, () => audio.ensureRunning(), { capture: true });
}

$('btnResetAudio').addEventListener('click', () => {
  audio.reset();
  playback = undefined;
  audio.init();
  audio.setFrequency(settings.toneHz);
  audio.setVolume(settings.volume);
  audio.play(tokensToToneSchedule(['V', 'V', 'V'], timings()));
  renderAudioStatus();
});

$('btnTestTone').addEventListener('click', () => {
  audio.init();
  audio.setFrequency(settings.toneHz);
  audio.setVolume(settings.volume);
  audio.play(tokensToToneSchedule(['V', 'V', 'V'], timings()));
  renderAudioStatus();
});

// ---------------------------------------------------------------- character stats

/** When the latest call started and when each of its letters ended (audio clock). */
let callTiming: { id: number; startS: number; endsMs: number[] } | undefined;
/** When the current letter to send became due. */
let sendSince: { id: number; index: number; at: number } | undefined;

/** Copy: from the end of the letter in the call to now (0 if typed while it was still sounding). */
function copyResponseMs(id: number, index: number): number | undefined {
  const ctx = audio.context;
  const end = callTiming?.id === id ? callTiming.endsMs[index] : undefined;
  if (!ctx || end === undefined) return undefined;
  return Math.max(0, (ctx.currentTime - callTiming!.startS) * 1000 - end);
}

/** Send: from when the letter became due until it was keyed. */
function sendResponseMs(id: number, index: number): number | undefined {
  if (!sendSince || sendSince.id !== id || sendSince.index !== index) return undefined;
  return performance.now() - sendSince.at;
}

/** Record one copied or sent letter. */
function track(
  token: Token,
  source: 'SEND' | 'RECEIVE',
  correct: boolean,
  given: Token | undefined,
  id: number,
  index: number,
  credit = 1,
): void {
  const skill: Skill = source === 'RECEIVE' ? 'copy' : 'send';
  const responseMs = skill === 'copy' ? copyResponseMs(id, index) : sendResponseMs(id, index);
  recordAttempt(stats, {
    token,
    skill,
    correct,
    given: correct ? undefined : (given ?? '?'),
    responseMs,
    credit: correct ? credit : undefined,
    at: Date.now(),
  });
  if (skill === 'send') sendSince = undefined; // re-armed for the next letter
  saveStats(storage, stats);
  if (isStatsPageOpen()) showStats();
}

function currentFocus(): Token[] {
  return focusFromWeights(weightsFromStats(combinedStats(stats)), settings.activeChars).map(
    (f) => f.token,
  );
}

function showStats(): void {
  renderStatsPage(stats, statsView, settings.activeChars, currentFocus());
  renderWeakButtons();
}

/** Weak-letter practice buttons show their letters and are disabled without weak letters. */
function renderWeakButtons(): void {
  for (const [cls, skill] of [
    ['weak-copy', 'copy'],
    ['weak-send', 'send'],
  ] as const) {
    const weak = weakLetters(stats, skill, settings.activeChars);
    document.querySelectorAll<HTMLButtonElement>(`.${cls}`).forEach((b) => {
      b.textContent = `${skill.toUpperCase()}: ${weak.length > 0 ? weak.join(' ') : 'none'}`;
      b.disabled = weak.length === 0;
      b.classList.toggle('opacity-40', weak.length === 0);
      b.title =
        weak.length > 0
          ? `Practise ${weak.join(' ')} (below 90 % in ${skill})`
          : `No ${skill} letters below 90 % with at least 3 attempts`;
    });
  }
}

$('btnStats').addEventListener('click', () => {
  pauseWatch();
  showStats();
  openStatsPage();
});
$('btnCloseStats').addEventListener('click', closeStatsPage);
document.querySelectorAll<HTMLElement>('.stats-filter').forEach((b) =>
  b.addEventListener('click', () => {
    statsView.filter = b.dataset.filter as StatsView['filter'];
    showStats();
  }),
);
document.querySelectorAll<HTMLElement>('.stats-sort').forEach((b) =>
  b.addEventListener('click', () => {
    statsView.sort = b.dataset.sort as StatsView['sort'];
    showStats();
  }),
);
$('btnResetStats').addEventListener('click', () => {
  if (!window.confirm('Reset all character statistics? This cannot be undone.')) return;
  stats = emptyStats();
  saveStats(storage, stats);
  showStats();
});

$('btnExportData').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(makeBackup(settings, stats), null, 2)], {
    type: 'application/json',
  });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = backupFileName();
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 0);
});

const importInput = $('importDataFile') as HTMLInputElement;
$('btnImportData').addEventListener('click', () => importInput.click());
importInput.addEventListener('change', async () => {
  const file = importInput.files?.[0];
  importInput.value = '';
  if (!file) return;
  try {
    const data = parseBackup(await file.text());
    const msg =
      'Replace your settings and stats in this browser with the backup? This cannot be undone.';
    if (!window.confirm(msg)) return;
    saveSettings(storage, data.settings);
    saveStats(storage, data.stats);
    window.location.reload();
  } catch (err) {
    window.alert(`Import failed: ${err instanceof Error ? err.message : String(err)}`);
  }
});

const openStationSettings = () => {
  pauseWatch();
  openSettings();
};

$('btnStartGame').addEventListener('click', () => startWatch('WATCH'));
$('btnStartShift').addEventListener('click', () => startWatch('SHIFT'));
$('btnReadiness').addEventListener('click', startDrill);
$('btnFamiliarity').addEventListener('click', () => {
  const g = newestGroup(settings.activeChars);
  startFamiliarity(g.label, g.letters);
});
$('btnFamPause').addEventListener('click', () => {
  if (!lesson) return;
  lesson.paused = !lesson.paused;
  restartLesson();
});
$('btnFamReplay').addEventListener('click', () => {
  if (lesson) lesson.paused = false;
  restartLesson();
});
$('btnFamSkip').addEventListener('click', () => {
  if (!lesson) return;
  lesson.index = Math.min(lesson.cards.length, lesson.index + 1);
  lesson.paused = false;
  restartLesson();
});
$('btnFamStop').addEventListener('click', stopFamiliarity);
$('btnFamHarbour').addEventListener('click', stopFamiliarity);
$('btnFamRepeat').addEventListener('click', () => {
  if (lesson) startFamiliarity(lesson.label, lesson.letters);
});
$('btnFamToCheck').addEventListener('click', () => {
  if (lesson) lesson.run++;
  lesson = undefined;
  startDrill();
});
$('chkFamVoice').addEventListener('change', () => {
  settings.familiarityVoice = $<HTMLInputElement>('chkFamVoice').checked;
  saveSettings(storage, settings);
});
$('btnDrillFamiliarity').addEventListener('click', () => {
  const g = newestGroup(settings.activeChars);
  startFamiliarity(g.label, g.letters);
});
$('btnReadinessSettings').addEventListener('click', startDrill);
$('btnDrillRetry').addEventListener('click', () =>
  drillMode.kind === 'weak' ? startWeakPractice(drillMode.skill) : startDrill(),
);
for (const [cls, skill] of [
  ['weak-copy', 'copy'],
  ['weak-send', 'send'],
] as const) {
  document
    .querySelectorAll<HTMLElement>(`.${cls}`)
    .forEach((b) => b.addEventListener('click', () => startWeakPractice(skill)));
}
$('btnDrillHarbour').addEventListener('click', () => {
  drill = undefined;
  showScreen('START');
  updateHud(undefined, settings);
});
$('btnRetryTier').addEventListener('click', () => startWatch('SHIFT', shiftData));
$('btnLoadCode').addEventListener('click', loadShiftCode);
$('inpShiftCode').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') loadShiftCode();
});
const stepTier = (d: number) => {
  settings.riftTier = Math.min(settings.riftBest, clampTier(settings.riftTier + d));
  saveSettings(storage, settings);
  renderTierPicker();
};
$('btnTierDown').addEventListener('click', () => stepTier(-1));
$('btnTierUp').addEventListener('click', () => stepTier(1));
$('btnStartSettings').addEventListener('click', openStationSettings);
$('btnOpenSettings').addEventListener('click', openStationSettings);
$('btnCloseSettings').addEventListener('click', closeSettings);
$('btnWatchToggle').addEventListener('click', toggleWatch);
$('btnResume').addEventListener('click', resumeWatch);
$('btnEndWatch').addEventListener('click', () => endWatch(true));
$('btnRetry').addEventListener('click', () => {
  if (!shift()) return startWatch('WATCH');
  if (nextShiftData) return startWatch('SHIFT', nextShiftData); // cleared: next tier
  startWatch('SHIFT', shiftData && newShiftData(shiftData.tier, shiftData)); // failed: new seed
});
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
  isPlaying: () =>
    (screen === 'PLAYING' || screen === 'DRILL') && !isSettingsOpen() && !isStatsPageOpen(),
  bindings: () => ({ dit: settings.ditKey, dah: settings.dahKey }),
  receiveActive: () =>
    screen === 'DRILL' ? drillMode.skill === 'copy' : session?.locked()?.mode === 'RECEIVE',
  paddle,
  straight,
  clearBuffer: () => buffer.clear(),
  replay: () => (screen === 'DRILL' ? replayDrill() : replay()),
  typed: (token) =>
    screen === 'DRILL' ? drillAnswer(token) : session && apply(session.answer(token, 'RECEIVE')),
  escape: () => {
    if (isStatsPageOpen()) closeStatsPage();
    else if (isSettingsOpen()) closeSettings();
    else if (isCheatSheetOpen()) closeCheatSheet();
    else if (screen === 'PLAYING') pauseWatch();
    else if (screen === 'PAUSED') resumeWatch();
    else if (screen === 'DRILL') abandonDrill();
    else if (screen === 'FAMILIAR') stopFamiliarity();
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
renderAudioStatus();
showScreen('START');

startLoop((dt, now) => {
  if (screen === 'PLAYING' && session) {
    apply(session.update(dt));
    syncLock();
    if (screen === 'PLAYING') {
      updateClocks(session);
      updateShiftPanel(shift(), shiftData && encodeShiftCode(shiftData));
    }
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
      transmitterId: atSea ? session?.transmitter()?.id : undefined,
      weather: atSea ? (shift()?.plan.biome ?? HARBOUR) : HARBOUR,
      time: session?.stats.elapsed ?? 0,
    },
    now,
    screen === 'PAUSED' ? 0 : dt,
  );
  scope.draw(audio.analyser);
  if (isSettingsOpen()) {
    $('audioMeter').style.width = `${Math.min(100, Math.round(audio.signalPeak() * 250))}%`;
  }
});

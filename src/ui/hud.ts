import { MORSE_MAP } from '../cw/morse';
import type { Enemy } from '../game/enemy';
import { formatClock, type Session } from '../game/session';
import type { Settings } from '../settings/settings';
import type { BuffId } from '../game/enemy';
import type { RiftSession } from '../game/riftSession';
import { $, el, show } from './dom';

export const MAX_LIVES = 5;

export function updateHud(session: Session | undefined, settings: Settings): void {
  const call = $('hudCallSign');
  call.textContent = settings.callSign ? `OP ${settings.callSign}` : '';
  show(call, settings.callSign !== '');
  $('scopeModeBadge').textContent = `${session?.config.mode ?? settings.mode} MODE`;
  $('scopeStatus').textContent =
    `${settings.toneHz} Hz • ${settings.charWpm}/${settings.effWpm} WPM`;
  if (!session) return;

  $('hudScore').textContent = String(session.score);
  $('hudCombo').textContent = `x${session.combo}`;
  $('hudAcc').textContent = `${session.accuracy}%`;
  $('hudWave').textContent = String(session.wave);
  $('hudLevel').textContent = String(session.level);
  const lives = Math.max(0, session.lives);
  $('hudLives').textContent = '●'.repeat(lives) + '○'.repeat(Math.max(0, MAX_LIVES - lives));
  updateClocks(session);
}

/** Fast-changing values, refreshed every frame. */
export function updateClocks(session: Session): void {
  const s = session.stats;
  $('statKills').textContent = String(s.enemiesDestroyed);
  $('statCorrect').textContent = String(s.charsCorrect);
  $('statWrong').textContent = String(s.charsWrong);
  $('statResets').textContent = String(s.resets);
  $('statCpm').textContent = String(session.charsPerMinute);
  $('statElapsed').textContent = formatClock(s.elapsed);

  const left = session.levelTimeLeft;
  show($('hudTimerBox'), left !== undefined, 'flex');
  if (left !== undefined) {
    const timer = $('hudTimer');
    timer.textContent = formatClock(left);
    timer.classList.toggle('text-rose-400', left <= 10);
  }
}

/** Top-right TARGET pill for the locked vessel. */
export function updateTargetPill(locked: Enemy | undefined, showHints: boolean): void {
  const pill = $('targetHintPill');
  show(pill, locked !== undefined, 'flex');
  const replay = $('btnReplayAudio');
  if (!locked) {
    show(replay, false);
    return;
  }
  const isRec = locked.mode === 'RECEIVE';
  const done = locked.tokens.slice(0, locked.tokenIndex).join('');
  const rest = locked.tokens.length - locked.tokenIndex;
  const cs = $('pillCallsign');
  cs.textContent = isRec ? done + '?'.repeat(rest) : locked.tokens.join('');
  cs.className = `font-bold tracking-widest ${isRec ? 'text-cyan-300' : 'text-amber-300'}`;
  const cur = locked.tokens[locked.tokenIndex] ?? '';
  $('pillMorse').textContent = isRec
    ? locked.kind === 'buoy'
      ? 'READ THE LAMP'
      : 'LISTEN / COPY'
    : showHints
      ? (MORSE_MAP[cur] ?? '').replace(/\./g, '·').replace(/-/g, '—')
      : '';
  show(replay, isRec);
}

export function setHudToggles(settings: Settings): void {
  $('btnHintToggle').textContent = `HINT: ${settings.showMorseHints ? 'ON' : 'OFF'}`;
  $('btnMuteGame').textContent = `SFX: ${settings.sfxMuted ? 'OFF' : 'ON'}`;
}

const BUFF_NAME: Record<BuffId, string> = {
  turbo: 'TURBO BEACON ×2',
  calm: 'CALM SEAS',
  repair: 'HULL REPAIR',
};

/** Storm Shift progress panel (hidden for a normal watch). */
export function updateShiftPanel(shift: RiftSession | undefined): void {
  const panel = $('shiftPanel');
  show(panel, shift !== undefined, 'flex');
  if (!shift) return;
  $('shiftTier').textContent = String(shift.tier);
  $('shiftBiome').textContent = shift.plan.biome.name;
  const pct = Math.round(shift.progress);
  $('shiftPct').textContent = shift.guardian ? 'GUARDIAN' : `${pct}%`;
  $('shiftBar').style.width = `${pct}%`;
  const chips = [...shift.buffs].map(([b, left]) =>
    el(
      'span',
      'px-1.5 py-0.5 rounded bg-violet-500/20 border border-violet-400/50 text-violet-100',
      [`${BUFF_NAME[b]} ${Math.ceil(left)}s`],
    ),
  );
  $('shiftBuffs').replaceChildren(...chips);
}

let bannerTimer: number | undefined;

export function showLevelBanner(level: number | string, text: string): void {
  $('levelBannerTitle').textContent = typeof level === 'number' ? `LEVEL ${level}` : level;
  $('levelBannerText').textContent = text;
  const banner = $('levelBanner');
  show(banner, true, 'flex');
  window.clearTimeout(bannerTimer);
  bannerTimer = window.setTimeout(() => show(banner, false, 'flex'), 2200);
}

export function hideLevelBanner(): void {
  window.clearTimeout(bannerTimer);
  show($('levelBanner'), false, 'flex');
}

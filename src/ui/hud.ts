import { formatClock, type Session } from '../game/session';
import type { Settings } from '../settings/settings';
import { $, show } from './dom';

export function updateHud(session: Session, settings: Settings): void {
  const call = $('hudCallSign');
  call.textContent = settings.callSign ? `OP ${settings.callSign}` : '';
  show(call, settings.callSign !== '');
  $('hudScore').textContent = String(session.score).padStart(5, '0');
  $('hudCombo').textContent = `x${session.combo}`;
  $('hudAcc').textContent = `${session.accuracy}%`;
  $('hudWave').textContent = String(session.wave);
  $('hudLevel').textContent = String(session.level);
  $('hudModeBadge').textContent = `${settings.mode} MODE`;
  $('hudWpm').textContent = `${settings.charWpm} / ${settings.effWpm} WPM`;
  $('hudHearts').textContent = '♥'.repeat(Math.max(0, session.lives));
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

export function setHudToggles(settings: Settings): void {
  $('btnHintToggle').textContent = `HINT: ${settings.showMorseHints ? 'ON' : 'OFF'}`;
  $('btnMuteGame').textContent = `SFX: ${settings.sfxMuted ? 'OFF' : 'ON'}`;
}

let bannerTimer: number | undefined;

export function showLevelBanner(level: number, text: string): void {
  $('levelBannerTitle').textContent = `LEVEL ${level}`;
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

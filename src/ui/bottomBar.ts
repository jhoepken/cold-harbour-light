import type { Paddle } from '../cw/keyer';
import type { Token } from '../cw/morse';
import type { Settings } from '../settings/settings';
import { $, keyLabel, show } from './dom';

export function setBuffer(code: string, preview: Token | undefined): void {
  $('liveMorseBuffer').textContent = code || '_';
  $('decodedCharPreview').textContent = preview ?? '';
}

export function setPaddleVisual(p: Paddle, active: boolean): void {
  $(p === 'dit' ? 'btnDitPaddle' : 'btnDahPaddle').classList.toggle('paddle-pressed', active);
}

export function setStraightVisual(active: boolean): void {
  $('straightIndicator').classList.toggle('btn-brass-active', active);
}

export function setReceiveActive(active: boolean): void {
  show($('receiveIndicator'), active, 'flex');
  $('paddlePanel').classList.toggle('opacity-40', active);
}

export function setReceiveBars(active: boolean): void {
  for (const id of ['bar1', 'bar2', 'bar3']) $(id).classList.toggle('audio-bar-active', active);
}

export function setKeyLabels(settings: Settings): void {
  $('lblDitKey').textContent = `[${keyLabel(settings.ditKey)} / ←]`;
  $('lblDahKey').textContent = `[${keyLabel(settings.dahKey)} / →]`;
}

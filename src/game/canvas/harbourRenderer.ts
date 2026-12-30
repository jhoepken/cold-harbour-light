import { MORSE_MAP } from '../../cw/morse';
import { isKeyedAt, tokensToToneSchedule } from '../../cw/schedule';
import type { BuffId, Enemy } from '../enemy';
import { horizonY, project } from '../projection';
import type { Renderer, RenderView } from '../renderer';
import { BUOY_LIFETIME } from '../riftSession';
import { HARBOUR, type Weather } from '../weather';

const AMBER = '#f5a623';
const AMBER_BRIGHT = '#ffd27d';
const CYAN = '#5ce1e6';
const DANGER = '#e85d5d';
const GREEN = '#4ade80';
const GUARDIAN = '#c084fc';
const GUARDIAN_SCALE = 1.5;

export const BUFF_LABEL: Record<BuffId, string> = {
  turbo: 'TURBO BEACON',
  calm: 'CALM SEAS',
  repair: 'HULL REPAIR',
};
const FONT = 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';

const GLYPH_PX = 30;
const CELL_PAD = 5;
const CELL_GAP = 4;
/** Tag scale limits: distant vessels stay legible, close ones don't get huge. */
const TAG_MIN_SCALE = 0.85;
const TAG_MAX_SCALE = 1.15;
const URGENT = 0.72;

interface Drop {
  x: number;
  y: number;
  len: number;
  spd: number;
}

/** Stormy harbour watchroom view drawn with Canvas 2D. */
export class HarbourRenderer implements Renderer {
  private readonly ctx: CanvasRenderingContext2D;
  private w = 0;
  private h = 0;
  private dpr = 1;
  private sweep = 0;
  private rain: Drop[] = [];
  private weather: Weather = HARBOUR;

  constructor(private readonly canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D not supported');
    this.ctx = ctx;
  }

  resize(cssWidth: number, cssHeight: number, dpr: number): void {
    this.w = cssWidth;
    this.h = cssHeight;
    this.dpr = dpr;
    this.canvas.width = Math.round(cssWidth * dpr);
    this.canvas.height = Math.round(cssHeight * dpr);
    this.rain = Array.from({ length: Math.round((cssWidth * cssHeight) / 9000) }, () => ({
      x: Math.random() * cssWidth * 1.2,
      y: Math.random() * cssHeight,
      len: 12 + Math.random() * 16,
      spd: 340 + Math.random() * 220,
    }));
  }

  render(view: RenderView, now: number, dt: number): void {
    const { ctx } = this;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.save();
    if (view.shake > 0) {
      const mag = 6 * Math.min(1, view.shake / 0.12);
      ctx.translate((Math.random() - 0.5) * mag, (Math.random() - 0.5) * mag);
    }

    this.weather = view.weather;
    this.drawSea(now, dt);

    for (const d of view.departures) {
      this.drawVessel(d.enemy, d.x, d.y, d.scale, false, false, now, d.alpha);
    }
    if (view.playing) {
      const sorted = [...view.enemies].sort((a, b) => a.z - b.z);
      for (const e of sorted) {
        const p = project(e, this.w, this.h);
        const bob = Math.sin(now * 0.003 + e.pulse * 10) * 3;
        const lamp =
          e.kind === 'buoy' && e.mode === 'RECEIVE'
            ? buoyLamp(e, view)
            : e.mode === 'RECEIVE'
              ? view.lampOnId === e.id
              : idleBlink(now, e.pulse);
        this.drawVessel(e, p.x, p.y + bob, p.scale, e.id === view.lockedId, lamp, now, 1);
      }
      this.drawFog(now);
      for (const e of sorted) {
        const p = project(e, this.w, this.h);
        const bob = Math.sin(now * 0.003 + e.pulse * 10) * 3;
        this.drawTag(e, p.x, p.y + bob, p.scale, e.id === view.lockedId, view, now);
      }
    } else {
      this.drawFog(now);
    }

    for (const b of view.beams) {
      ctx.save();
      ctx.strokeStyle = b.color;
      ctx.globalAlpha = Math.max(0, b.life) * 0.85;
      ctx.lineWidth = 5 * b.life;
      ctx.shadowColor = b.color;
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.moveTo(b.x1, b.y1);
      ctx.lineTo(b.x2, b.y2);
      ctx.stroke();
      ctx.restore();
    }
    for (const p of view.particles) {
      ctx.fillStyle = p.color;
      ctx.globalAlpha = Math.max(0, Math.min(1, p.life * 1.5));
      ctx.fillRect(p.x, p.y, p.size, p.size);
    }
    ctx.globalAlpha = 1;

    this.drawPrecipitation(dt);
    ctx.restore();
  }

  private drawFog(now: number): void {
    const fog = this.weather.fog;
    if (fog <= 0) return;
    const { ctx, w, h } = this;
    const top = horizonY(h);
    const g = ctx.createLinearGradient(0, top - h * 0.15, 0, h);
    g.addColorStop(0, `rgba(150, 170, 185, ${fog * 0.55})`);
    g.addColorStop(0.5, `rgba(120, 140, 155, ${fog * 0.3})`);
    g.addColorStop(1, `rgba(90, 110, 125, ${fog * 0.12})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    // Drifting banks
    for (let i = 0; i < 5; i++) {
      const x = ((now * 0.012 * (1 + i * 0.3) + i * w * 0.27) % (w * 1.6)) - w * 0.3;
      const y = top + (h - top) * (0.1 + i * 0.16);
      const rad = w * 0.22;
      const bank = ctx.createRadialGradient(x, y, 0, x, y, rad);
      bank.addColorStop(0, `rgba(170, 190, 205, ${fog * 0.22})`);
      bank.addColorStop(1, 'rgba(170, 190, 205, 0)');
      ctx.fillStyle = bank;
      ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
  }

  private drawSea(now: number, dt: number): void {
    const { ctx, w, h } = this;
    const top = horizonY(h);

    const wx = this.weather;
    const sky = ctx.createLinearGradient(0, 0, 0, top);
    sky.addColorStop(0, wx.sky[0]);
    sky.addColorStop(0.65, wx.sky[1]);
    sky.addColorStop(1, wx.sky[2]);
    ctx.fillStyle = sky;
    ctx.fillRect(-20, -20, w + 40, top + 20);

    // Sweeping lighthouse beam from the watchroom lantern (top right)
    this.sweep += dt * 0.38;
    const sweepX = w * 0.5 + Math.sin(this.sweep) * w * 0.58;
    const beam = ctx.createLinearGradient(w * 0.92, h * 0.08, sweepX, top + 80);
    beam.addColorStop(0, `rgba(255, 224, 150, ${0.24 * wx.beam})`);
    beam.addColorStop(0.6, `rgba(245, 166, 35, ${0.09 * wx.beam})`);
    beam.addColorStop(1, 'rgba(245, 166, 35, 0)');
    ctx.fillStyle = beam;
    ctx.beginPath();
    ctx.moveTo(w * 0.92, h * 0.04);
    ctx.lineTo(sweepX - 110, top + 90);
    ctx.lineTo(sweepX + 110, top + 90);
    ctx.closePath();
    ctx.fill();

    const sea = ctx.createLinearGradient(0, top, 0, h);
    sea.addColorStop(0, wx.sea[0]);
    sea.addColorStop(0.55, wx.sea[1]);
    sea.addColorStop(1, wx.sea[2]);
    ctx.fillStyle = sea;
    ctx.fillRect(-20, top, w + 40, h - top + 20);

    ctx.strokeStyle = 'rgba(130, 175, 200, 0.14)';
    ctx.lineWidth = 1.5;
    for (let row = 0; row < 7; row++) {
      const yBase = top + (h - top) * (row / 7) + 12;
      ctx.beginPath();
      for (let x = 0; x <= w + 28; x += 28) {
        const wy = yBase + Math.sin(x * 0.015 + now * 0.0018 + row) * (2.5 + row * 0.8) * wx.waves;
        if (x === 0) ctx.moveTo(x, wy);
        else ctx.lineTo(x, wy);
      }
      ctx.stroke();
    }

    // Rocky shore
    ctx.fillStyle = '#060c11';
    ctx.beginPath();
    ctx.moveTo(-20, h + 20);
    ctx.lineTo(-20, h * 0.62);
    ctx.lineTo(w * 0.09, h * 0.68);
    ctx.lineTo(w * 0.18, h * 0.84);
    ctx.lineTo(w * 0.28, h + 20);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(w + 20, h + 20);
    ctx.lineTo(w + 20, h * 0.64);
    ctx.lineTo(w * 0.91, h * 0.72);
    ctx.lineTo(w * 0.82, h * 0.88);
    ctx.lineTo(w * 0.74, h + 20);
    ctx.closePath();
    ctx.fill();
    // Breakers along the rocks line
    ctx.strokeStyle = 'rgba(200, 225, 240, 0.12)';
    ctx.setLineDash([6, 10]);
    ctx.beginPath();
    ctx.moveTo(0, h * 0.8);
    ctx.lineTo(w, h * 0.8);
    ctx.stroke();
    ctx.setLineDash([]);

    if (wx.narrows) {
      ctx.fillStyle = '#060c11';
      for (const [cx, cy, rw] of [
        [0.3, 0.6, 0.05],
        [0.66, 0.66, 0.06],
        [0.48, 0.72, 0.035],
      ] as const) {
        ctx.beginPath();
        ctx.moveTo(w * (cx - rw), h * (cy + 0.03));
        ctx.lineTo(w * (cx - rw * 0.4), h * (cy - 0.03));
        ctx.lineTo(w * (cx + rw * 0.2), h * (cy - 0.045));
        ctx.lineTo(w * (cx + rw), h * (cy + 0.03));
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(200, 225, 240, 0.18)';
        ctx.beginPath();
        ctx.moveTo(w * (cx - rw * 1.2), h * (cy + 0.035));
        ctx.lineTo(w * (cx + rw * 1.2), h * (cy + 0.035));
        ctx.stroke();
      }
    }
    if (wx.ice) {
      for (let i = 0; i < 9; i++) {
        const fx = ((i * 0.137 + now * 0.000004 * ((i % 3) + 1)) % 1.1) - 0.05;
        const fy = 0.4 + ((i * 0.29) % 0.5);
        const fw = (18 + (i % 4) * 10) * (0.6 + fy);
        ctx.fillStyle = 'rgba(215, 232, 242, 0.55)';
        ctx.beginPath();
        ctx.ellipse(w * fx, h * fy, fw, fw * 0.28, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  private drawPrecipitation(dt: number): void {
    const { ctx, w, h } = this;
    const { precipitation, snow } = this.weather;
    if (precipitation <= 0) return;
    const count = Math.min(this.rain.length, Math.round(this.rain.length * precipitation));
    const extra = Math.max(0, Math.round(this.rain.length * (precipitation - 1)));
    ctx.strokeStyle = 'rgba(180, 210, 230, 0.22)';
    ctx.fillStyle = 'rgba(235, 242, 248, 0.75)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i < count + extra; i++) {
      const r = this.rain[i % this.rain.length]!;
      const ox = i >= count ? 37 * (i - count) : 0;
      if (i < count) {
        const spd = snow ? r.spd * 0.18 : r.spd;
        r.y += spd * dt;
        r.x -= spd * (snow ? 0.3 : 0.14) * dt;
        if (r.y > h) {
          r.y = -20;
          r.x = Math.random() * w * 1.2;
        }
      }
      const x = (r.x + ox) % (w * 1.2);
      const y = (r.y + ox * 1.7) % h;
      if (snow) ctx.rect(x, y, 2, 2);
      else {
        ctx.moveTo(x, y);
        ctx.lineTo(x - r.len * 0.14, y + r.len);
      }
    }
    if (snow) ctx.fill();
    else ctx.stroke();
  }

  private drawBuoy(
    e: Enemy,
    x: number,
    y: number,
    scale: number,
    isTarget: boolean,
    lampOn: boolean,
  ): void {
    const { ctx } = this;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.strokeStyle = isTarget ? AMBER_BRIGHT : 'rgba(200,220,235,0.5)';
    ctx.lineWidth = isTarget ? 2 : 1;
    // Float
    ctx.fillStyle = '#7a1f1f';
    ctx.beginPath();
    ctx.ellipse(0, 6, 16, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Striped cage
    ctx.beginPath();
    ctx.moveTo(-10, 4);
    ctx.lineTo(-4, -26);
    ctx.lineTo(4, -26);
    ctx.lineTo(10, 4);
    ctx.closePath();
    ctx.fillStyle = '#b52b2b';
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#e8eef2';
    ctx.fillRect(-7, -12, 14, 5);
    // Beacon light
    const r = lampOn ? 20 : 3;
    const g = ctx.createRadialGradient(0, -30, 1, 0, -30, r);
    g.addColorStop(0, lampOn ? 'rgba(255,230,150,1)' : '#7a5a20');
    g.addColorStop(1, 'rgba(245,166,35,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, -30, r, 0, Math.PI * 2);
    ctx.fill();
    void e;
    ctx.restore();
  }

  private drawVessel(
    e: Enemy,
    x: number,
    y: number,
    scale: number,
    isTarget: boolean,
    lampOn: boolean,
    now: number,
    alpha: number,
  ): void {
    const { ctx } = this;
    if (e.kind === 'buoy') return this.drawBuoy(e, x, y, scale, isTarget, lampOn);
    const isRec = e.mode === 'RECEIVE';
    const isGuardian = e.kind === 'guardian';
    const accent = isGuardian ? GUARDIAN : isRec ? CYAN : e.z > URGENT ? DANGER : AMBER;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x, y);
    ctx.scale(scale * (isGuardian ? GUARDIAN_SCALE : 1), scale * (isGuardian ? GUARDIAN_SCALE : 1));
    if (isGuardian) {
      ctx.shadowColor = GUARDIAN;
      ctx.shadowBlur = 16;
    }

    ctx.fillStyle = '#0a121a';
    ctx.strokeStyle = isTarget || isGuardian ? accent : 'rgba(200,220,235,0.4)';
    ctx.lineWidth = isTarget ? 2 : 1;
    if (isTarget) {
      ctx.shadowColor = accent;
      ctx.shadowBlur = 10;
    }

    // Hull
    ctx.beginPath();
    ctx.moveTo(-42, 0);
    ctx.lineTo(44, 0);
    ctx.lineTo(32, 16);
    ctx.lineTo(-34, 16);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.shadowBlur = 0;

    // Superstructure by vessel type: 0 cargo, 1 trawler, 2 tug
    if (e.variant === 0) {
      ctx.fillRect(14, -14, 22, 14);
      ctx.strokeRect(14, -14, 22, 14);
      ctx.fillRect(-30, -9, 12, 9);
      ctx.strokeRect(-30, -9, 12, 9);
      ctx.fillRect(-14, -9, 12, 9);
      ctx.strokeRect(-14, -9, 12, 9);
    } else if (e.variant === 1) {
      ctx.fillRect(-16, -16, 28, 16);
      ctx.strokeRect(-16, -16, 28, 16);
      ctx.beginPath();
      ctx.moveTo(18, 0);
      ctx.lineTo(36, -26);
      ctx.stroke();
    } else {
      ctx.fillRect(-10, -18, 24, 18);
      ctx.strokeRect(-10, -18, 24, 18);
      ctx.fillRect(-4, -26, 8, 8);
      ctx.strokeRect(-4, -26, 8, 8);
    }

    // Mast & lamp
    ctx.beginPath();
    ctx.moveTo(0, -16);
    ctx.lineTo(0, -38);
    ctx.stroke();
    if (lampOn) {
      const g = ctx.createRadialGradient(0, -40, 1, 0, -40, 26);
      g.addColorStop(0, isRec ? 'rgba(92,225,230,1)' : 'rgba(255,220,130,1)');
      g.addColorStop(1, isRec ? 'rgba(92,225,230,0)' : 'rgba(245,166,35,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, -40, 26, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = isRec ? '#1d4a4c' : '#5c4218';
      ctx.beginPath();
      ctx.arc(0, -40, 3, 0, Math.PI * 2);
      ctx.fill();
    }

    // Wake
    ctx.strokeStyle = 'rgba(200,225,240,0.18)';
    ctx.beginPath();
    const wobble = Math.sin(now * 0.004 + e.pulse) * 3;
    ctx.moveTo(-40, 17);
    ctx.quadraticCurveTo(-60, 20 + wobble, -78, 18);
    ctx.stroke();

    ctx.restore();
  }

  /** Callsign tag above a vessel, drawn in screen space at a readable size. */
  private drawTag(
    e: Enemy,
    x: number,
    y: number,
    scale: number,
    isTarget: boolean,
    view: RenderView,
    now: number,
  ): void {
    const { ctx } = this;
    const ts = Math.min(TAG_MAX_SCALE, Math.max(TAG_MIN_SCALE, scale));
    const hull = e.kind === 'guardian' ? GUARDIAN_SCALE : e.kind === 'buoy' ? 0.8 : 1;
    ctx.save();
    ctx.translate(Math.round(x), Math.round(y - 50 * scale * hull - 6));
    ctx.scale(ts, ts);

    const isRec = e.mode === 'RECEIVE';
    const standby = isRec && e.kind !== 'buoy' && view.transmitterId !== e.id;
    let bar = e.z;
    if (e.kind === 'buoy') {
      bar = Math.min(1, Math.max(0, (view.time - (e.spawnedAt ?? view.time)) / BUOY_LIFETIME));
    }
    const top = this.drawPlate(e, isTarget, now, bar, standby);

    const cur = e.tokens[e.tokenIndex] ?? '';
    const code = MORSE_MAP[cur];
    let captionY = top - 6;
    if (!isRec && view.showHints && code) {
      this.drawHint(code, captionY);
      captionY -= 24;
    }
    if (e.kind === 'buoy') {
      const buff = e.buff ? BUFF_LABEL[e.buff] : '';
      this.drawCaption(
        isRec ? `READ THE LAMP • ${buff}` : `RELAY BUOY • ${buff}`,
        captionY,
        AMBER_BRIGHT,
      );
    } else if (e.kind === 'guardian') {
      const phase = isRec
        ? standby
          ? ' • STANDBY'
          : ' • COPY'
        : e.exchange === false
          ? ' • KEY IT BACK'
          : '';
      this.drawCaption(`GUARDIAN${phase}`, captionY, GUARDIAN);
    } else if (isRec) {
      this.drawCaption(
        standby ? 'STANDBY' : isTarget ? 'COPY • LISTEN' : 'AUDIO CW',
        captionY,
        CYAN,
      );
    }
    ctx.restore();
  }

  private drawCaption(text: string, bottom: number, color: string): void {
    const { ctx } = this;
    ctx.font = `bold 11px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.85;
    ctx.fillText(text, 0, bottom - 2);
    ctx.globalAlpha = 1;
  }

  /** Morse hint as bold dots and dashes on a dark pill, bottom edge at `bottom`. */
  private drawHint(code: string, bottom: number): void {
    const { ctx } = this;
    const gap = 5;
    const dot = 7;
    const dash = 20;
    const widths = [...code].map((c) => (c === '.' ? dot : dash));
    const w = widths.reduce((a, b) => a + b, 0) + gap * (widths.length - 1);
    const h = 18;
    ctx.fillStyle = 'rgba(7, 13, 20, 0.92)';
    ctx.strokeStyle = 'rgba(245, 166, 35, 0.6)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(-w / 2 - 10, bottom - h, w + 20, h, 9);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = AMBER;
    let x = -w / 2;
    const cy = bottom - h / 2;
    for (const cw of widths) {
      ctx.beginPath();
      ctx.roundRect(x, cy - dot / 2, cw, dot, dot / 2);
      ctx.fill();
      x += cw + gap;
    }
  }

  /**
   * One cell per token, bottom edge (including the distance bar) at y = 0:
   * sent = struck through on a tinted chip; current = solid chip with caret;
   * pending = bright white. Returns the plate's top y.
   */
  private drawPlate(e: Enemy, isTarget: boolean, now: number, bar = e.z, dim = false): number {
    const { ctx } = this;
    const isRec = e.mode === 'RECEIVE';
    const labels = e.tokens.map((t, i) => (isRec && i >= e.tokenIndex ? '?' : t));
    const multi = e.tokens.length > 1;
    const glyphFont = `bold ${GLYPH_PX}px ${FONT}`;
    const counterFont = `bold 13px ${FONT}`;
    const accent = e.kind === 'guardian' ? GUARDIAN : isRec ? CYAN : e.z > URGENT ? DANGER : AMBER;
    if (dim) ctx.globalAlpha = 0.55;

    ctx.font = glyphFont;
    const widths = labels.map(
      (l) => Math.max(ctx.measureText(l).width, GLYPH_PX * 0.6) + CELL_PAD * 2,
    );
    const cellsW = widths.reduce((a, b) => a + b, 0) + CELL_GAP * (labels.length - 1);
    ctx.font = counterFont;
    const counter = `${e.tokenIndex}/${e.tokens.length}`;
    const counterW = multi ? ctx.measureText(counter).width + 12 : 0;
    const plateW = Math.max(64, cellsW + counterW + 16);
    const barH = 4;
    const plateH = GLYPH_PX + 18 + barH + 4;
    const top = -plateH;
    const midY = top + (GLYPH_PX + 18) / 2 + 1;

    ctx.fillStyle = 'rgba(7, 13, 20, 0.94)';
    ctx.strokeStyle = isTarget ? accent : 'rgba(179,138,59,0.55)';
    ctx.lineWidth = isTarget ? 2.5 : 1.5;
    ctx.beginPath();
    ctx.roundRect(-plateW / 2, top, plateW, plateH, 8);
    ctx.fill();
    ctx.stroke();

    const cellTop = top + 5;
    const cellH = GLYPH_PX + 8;
    let x = -plateW / 2 + 8;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    labels.forEach((label, i) => {
      const w = widths[i]!;
      const cx = x + w / 2;
      const state = i < e.tokenIndex ? 'sent' : i === e.tokenIndex ? 'current' : 'pending';
      ctx.font = glyphFont;
      const done = isRec ? CYAN : GREEN;

      if (state === 'sent') {
        ctx.fillStyle = isRec ? 'rgba(92, 225, 230, 0.16)' : 'rgba(74, 222, 128, 0.16)';
        ctx.beginPath();
        ctx.roundRect(x, cellTop, w, cellH, 5);
        ctx.fill();
        ctx.fillStyle = done;
        ctx.globalAlpha = 0.8;
        ctx.fillText(label, cx, midY);
        ctx.globalAlpha = 1;
        ctx.strokeStyle = done;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x + 4, midY);
        ctx.lineTo(x + w - 4, midY);
        ctx.stroke();
      } else if (state === 'current') {
        ctx.fillStyle = isRec ? CYAN : AMBER_BRIGHT;
        ctx.beginPath();
        ctx.roundRect(x, cellTop, w, cellH, 5);
        ctx.fill();
        ctx.fillStyle = '#0a0703';
        ctx.fillText(label, cx, midY);
        if (isTarget && Math.floor(now / 350) % 2 === 0) {
          ctx.fillStyle = isRec ? CYAN : AMBER_BRIGHT;
          ctx.fillRect(x + 2, cellTop + cellH + 1, w - 4, 2);
        }
      } else {
        ctx.fillStyle = isRec ? CYAN : '#f4f8fb';
        ctx.fillText(label, cx, midY);
      }
      x += w + CELL_GAP;
    });

    if (multi) {
      ctx.font = counterFont;
      ctx.textAlign = 'right';
      ctx.fillStyle = e.tokenIndex > 0 ? (isRec ? CYAN : GREEN) : 'rgba(255,255,255,0.6)';
      ctx.fillText(counter, plateW / 2 - 8, midY);
    }

    // Distance-to-rocks bar
    const barW = plateW - 16;
    const barY = -barH - 4;
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(-barW / 2, barY, barW, barH);
    ctx.fillStyle = e.kind !== 'buoy' && e.z > URGENT ? DANGER : accent;
    ctx.fillRect(-barW / 2, barY, barW * Math.min(1, bar), barH);
    ctx.globalAlpha = 1;

    return top;
  }
}

/** Lead-in before a receive buoy starts flashing, and the pause between repeats (in dits). */
const LAMP_LEAD_MS = 600;
const LAMP_REPEAT_GAP_DITS = 7;

/** A receive buoy flashes its callsign in Morse on its beacon light, repeating. */
function buoyLamp(e: Enemy, view: RenderView): boolean {
  const schedule = tokensToToneSchedule(e.tokens, view.timings);
  const tMs = (view.time - (e.spawnedAt ?? view.time)) * 1000 - LAMP_LEAD_MS;
  const gap = Math.max(view.timings.wordGap, view.timings.dit * LAMP_REPEAT_GAP_DITS);
  return isKeyedAt(schedule, tMs, gap);
}

/** Idle mast-lamp blink for SEND vessels (purely decorative). */
function idleBlink(now: number, phase: number): boolean {
  const t = (now / 1000 + phase) % 0.63;
  return t < 0.18;
}

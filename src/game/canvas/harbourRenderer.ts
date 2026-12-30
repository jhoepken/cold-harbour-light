import { MORSE_MAP } from '../../cw/morse';
import type { Enemy } from '../enemy';
import { horizonY, project } from '../projection';
import type { Renderer, RenderView } from '../renderer';

const AMBER = '#f5a623';
const AMBER_BRIGHT = '#ffd27d';
const CYAN = '#5ce1e6';
const DANGER = '#e85d5d';
const GREEN = '#4ade80';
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

    this.drawSea(now, dt);

    for (const d of view.departures) {
      this.drawVessel(d.enemy, d.x, d.y, d.scale, false, false, now, d.alpha);
    }
    if (view.playing) {
      const sorted = [...view.enemies].sort((a, b) => a.z - b.z);
      for (const e of sorted) {
        const p = project(e, this.w, this.h);
        const bob = Math.sin(now * 0.003 + e.pulse * 10) * 3;
        const lamp = e.mode === 'RECEIVE' ? view.lampOnId === e.id : idleBlink(now, e.pulse);
        this.drawVessel(e, p.x, p.y + bob, p.scale, e.id === view.lockedId, lamp, now, 1);
      }
      for (const e of sorted) {
        const p = project(e, this.w, this.h);
        const bob = Math.sin(now * 0.003 + e.pulse * 10) * 3;
        this.drawTag(e, p.x, p.y + bob, p.scale, e.id === view.lockedId, view.showHints, now);
      }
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

    this.drawRain(dt);
    ctx.restore();
  }

  private drawSea(now: number, dt: number): void {
    const { ctx, w, h } = this;
    const top = horizonY(h);

    const sky = ctx.createLinearGradient(0, 0, 0, top);
    sky.addColorStop(0, '#050b12');
    sky.addColorStop(0.65, '#0c1b29');
    sky.addColorStop(1, '#152938');
    ctx.fillStyle = sky;
    ctx.fillRect(-20, -20, w + 40, top + 20);

    // Sweeping lighthouse beam from the watchroom lantern (top right)
    this.sweep += dt * 0.38;
    const sweepX = w * 0.5 + Math.sin(this.sweep) * w * 0.58;
    const beam = ctx.createLinearGradient(w * 0.92, h * 0.08, sweepX, top + 80);
    beam.addColorStop(0, 'rgba(255, 224, 150, 0.24)');
    beam.addColorStop(0.6, 'rgba(245, 166, 35, 0.09)');
    beam.addColorStop(1, 'rgba(245, 166, 35, 0)');
    ctx.fillStyle = beam;
    ctx.beginPath();
    ctx.moveTo(w * 0.92, h * 0.04);
    ctx.lineTo(sweepX - 110, top + 90);
    ctx.lineTo(sweepX + 110, top + 90);
    ctx.closePath();
    ctx.fill();

    const sea = ctx.createLinearGradient(0, top, 0, h);
    sea.addColorStop(0, '#0c1d2b');
    sea.addColorStop(0.55, '#07131e');
    sea.addColorStop(1, '#040a10');
    ctx.fillStyle = sea;
    ctx.fillRect(-20, top, w + 40, h - top + 20);

    ctx.strokeStyle = 'rgba(130, 175, 200, 0.14)';
    ctx.lineWidth = 1.5;
    for (let row = 0; row < 7; row++) {
      const yBase = top + (h - top) * (row / 7) + 12;
      ctx.beginPath();
      for (let x = 0; x <= w + 28; x += 28) {
        const wy = yBase + Math.sin(x * 0.015 + now * 0.0018 + row) * (2.5 + row * 0.8);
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
  }

  private drawRain(dt: number): void {
    const { ctx, w, h } = this;
    ctx.strokeStyle = 'rgba(180, 210, 230, 0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const r of this.rain) {
      r.y += r.spd * dt;
      r.x -= r.spd * 0.14 * dt;
      if (r.y > h) {
        r.y = -20;
        r.x = Math.random() * w * 1.2;
      }
      ctx.moveTo(r.x, r.y);
      ctx.lineTo(r.x - r.len * 0.14, r.y + r.len);
    }
    ctx.stroke();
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
    const isRec = e.mode === 'RECEIVE';
    const accent = isRec ? CYAN : e.z > URGENT ? DANGER : AMBER;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x, y);
    ctx.scale(scale, scale);

    ctx.fillStyle = '#0a121a';
    ctx.strokeStyle = isTarget ? accent : 'rgba(200,220,235,0.4)';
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
    showHints: boolean,
    now: number,
  ): void {
    const { ctx } = this;
    const ts = Math.min(TAG_MAX_SCALE, Math.max(TAG_MIN_SCALE, scale));
    ctx.save();
    ctx.translate(Math.round(x), Math.round(y - 50 * scale - 6));
    ctx.scale(ts, ts);

    const top = this.drawPlate(e, isTarget, now);

    const cur = e.tokens[e.tokenIndex] ?? '';
    const code = MORSE_MAP[cur];
    if (e.mode === 'RECEIVE') {
      this.drawCaption(isTarget ? 'COPY • LISTEN' : 'AUDIO CW', top - 6, CYAN);
    } else if (showHints && code) {
      this.drawHint(code, top - 6);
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
  private drawPlate(e: Enemy, isTarget: boolean, now: number): number {
    const { ctx } = this;
    const isRec = e.mode === 'RECEIVE';
    const labels = e.tokens.map((t, i) => (isRec && i >= e.tokenIndex ? '?' : t));
    const multi = e.tokens.length > 1;
    const glyphFont = `bold ${GLYPH_PX}px ${FONT}`;
    const counterFont = `bold 13px ${FONT}`;
    const accent = isRec ? CYAN : e.z > URGENT ? DANGER : AMBER;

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
    ctx.fillStyle = e.z > URGENT ? DANGER : accent;
    ctx.fillRect(-barW / 2, barY, barW * Math.min(1, e.z), barH);

    return top;
  }
}

/** Idle mast-lamp blink for SEND vessels (purely decorative). */
function idleBlink(now: number, phase: number): boolean {
  const t = (now / 1000 + phase) % 0.63;
  return t < 0.18;
}

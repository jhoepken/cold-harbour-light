import { MORSE_MAP } from '../../cw/morse';
import type { Enemy } from '../enemy';
import { horizonY, project } from '../projection';
import type { Renderer, RenderView } from '../renderer';

const GREEN = '#39ff88';
const AMBER = '#ffb833';
const RED = '#ff3b5c';
const CYAN = '#2de2e6';
const FONT = '"Share Tech Mono", monospace';
const GLYPH_PX = 34;
const CELL_PAD = 5;
const CELL_GAP = 4;
/** Label scale limits: far enemies stay legible, near ones don't get huge. */
const PLATE_MIN_SCALE = 0.8;
const PLATE_MAX_SCALE = 1.2;

export class Canvas2DRenderer implements Renderer {
  private readonly ctx: CanvasRenderingContext2D;
  private w = 0;
  private h = 0;
  private dpr = 1;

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
    this.canvas.style.width = `${cssWidth}px`;
    this.canvas.style.height = `${cssHeight}px`;
  }

  render(view: RenderView, now: number): void {
    const { ctx } = this;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.save();
    if (view.shake > 0) {
      const mag = 7 * Math.min(1, view.shake / 0.12);
      ctx.translate((Math.random() - 0.5) * mag, (Math.random() - 0.5) * mag);
    }

    this.drawGrid(now, view.gridSpeed);

    if (view.playing) {
      const sorted = [...view.enemies].sort((a, b) => a.z - b.z);
      for (const e of sorted) this.drawEnemy(e, e.id === view.lockedId, view.showHints, now);
    }

    for (const l of view.lasers) {
      ctx.strokeStyle = l.color;
      ctx.globalAlpha = Math.max(0, l.life);
      ctx.lineWidth = 4 * l.life;
      ctx.beginPath();
      ctx.moveTo(l.x1, l.y1);
      ctx.lineTo(l.x2, l.y2);
      ctx.stroke();
    }
    for (const p of view.particles) {
      ctx.fillStyle = p.color;
      ctx.globalAlpha = Math.max(0, Math.min(1, p.life));
      ctx.fillRect(p.x, p.y, p.size, p.size);
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  private drawGrid(now: number, speed: number): void {
    const { ctx, w, h } = this;
    const top = horizonY(h);

    ctx.fillStyle = '#040907';
    ctx.fillRect(-20, -20, w + 40, h + 40);

    const grad = ctx.createRadialGradient(w / 2, top, 10, w / 2, top, w * 0.65);
    grad.addColorStop(0, 'rgba(57, 255, 136, 0.14)');
    grad.addColorStop(1, 'rgba(4, 9, 7, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(57, 255, 136, 0.18)';
    ctx.lineWidth = 1;
    for (let i = -5; i <= 5; i++) {
      ctx.beginPath();
      ctx.moveTo(w / 2 + i * 24, top);
      ctx.lineTo(w / 2 + i * (w * 0.22), h);
      ctx.stroke();
    }

    const offset = (now * 0.00045 * speed) % 1;
    for (let i = 0; i < 8; i++) {
      const t = (i / 8 + offset) % 1;
      const y = top + Math.pow(t, 1.8) * (h - top);
      ctx.strokeStyle = `rgba(57, 255, 136, ${0.06 + t * 0.2})`;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
  }

  private drawEnemy(enemy: Enemy, isLocked: boolean, showHints: boolean, now: number): void {
    const { ctx } = this;
    const { x, y, scale } = project(enemy, this.w, this.h);
    const bob = Math.sin(now * 0.005 + enemy.pulse) * 6 * scale;
    const isRec = enemy.mode === 'RECEIVE';
    const primary = isRec ? CYAN : enemy.z > 0.78 ? RED : GREEN;

    ctx.save();
    ctx.translate(x, y + bob);
    ctx.scale(scale, scale);

    ctx.strokeStyle = primary;
    ctx.fillStyle = isRec ? 'rgba(10, 40, 46, 0.75)' : 'rgba(10, 32, 20, 0.78)';
    ctx.lineWidth = isLocked ? 3 : 2;
    ctx.shadowColor = primary;
    ctx.shadowBlur = isLocked ? 18 : 8;

    ctx.beginPath();
    const shapes: Record<0 | 1 | 2, [number, number][]> = {
      0: [
        [0, -34],
        [28, -16],
        [24, 22],
        [10, 34],
        [-10, 34],
        [-24, 22],
        [-28, -16],
      ],
      1: [
        [-38, -8],
        [-16, -28],
        [16, -28],
        [38, -8],
        [22, 20],
        [0, 32],
        [-22, 20],
      ],
      2: [
        [0, -36],
        [34, 0],
        [0, 34],
        [-34, 0],
      ],
    };
    shapes[enemy.variant].forEach(([px, py], i) =>
      i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py),
    );
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = enemy.z > 0.75 ? RED : AMBER;
    ctx.beginPath();
    ctx.arc(-11, -4, 4.5, 0, Math.PI * 2);
    ctx.arc(11, -4, 4.5, 0, Math.PI * 2);
    ctx.fill();

    if (isLocked) {
      ctx.shadowBlur = 12;
      ctx.strokeStyle = AMBER;
      ctx.lineWidth = 2.5;
      const r = 46;
      const c = 12;
      ctx.beginPath();
      ctx.moveTo(-r, -r + c);
      ctx.lineTo(-r, -r);
      ctx.lineTo(-r + c, -r);
      ctx.moveTo(r - c, -r);
      ctx.lineTo(r, -r);
      ctx.lineTo(r, -r + c);
      ctx.moveTo(-r, r - c);
      ctx.lineTo(-r, r);
      ctx.lineTo(-r + c, r);
      ctx.moveTo(r - c, r);
      ctx.lineTo(r, r);
      ctx.lineTo(r, r - c);
      ctx.stroke();
    }

    ctx.restore();

    // Labels are drawn in screen space with a readable minimum size,
    // instead of shrinking with the enemy all the way to the horizon.
    const ps = Math.min(PLATE_MAX_SCALE, Math.max(PLATE_MIN_SCALE, scale));
    ctx.save();
    ctx.translate(Math.round(x), Math.round(y + bob - 40 * scale - 8));
    ctx.scale(ps, ps);
    ctx.shadowBlur = 0;
    const plateTop = this.drawPlate(enemy, isLocked, primary, now);

    const cur = enemy.tokens[enemy.tokenIndex] ?? '';
    const code = MORSE_MAP[cur];
    if (!isRec && showHints && code) this.drawHint(code, plateTop - 6);

    ctx.restore();
  }

  /** Morse hint as bold dots and dashes on a dark pill, bottom edge at `bottom`. */
  private drawHint(code: string, bottom: number): void {
    const { ctx } = this;
    const gap = 5;
    const dot = 7;
    const dash = 20;
    const widths = [...code].map((c) => (c === '.' ? dot : dash));
    const w = widths.reduce((a, b) => a + b, 0) + gap * (widths.length - 1);
    const h = 20;
    ctx.fillStyle = 'rgba(4, 12, 8, 0.92)';
    ctx.strokeStyle = 'rgba(255, 184, 51, 0.6)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(-w / 2 - 10, bottom - h, w + 20, h, 10);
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
   * Target label as one cell per token, anchored with its bottom edge at y = 0:
   * sent = struck through on a tinted chip; current = solid chip with caret;
   * pending = bright white. Multi-token targets also get a progress counter.
   * Returns the plate's top y.
   */
  private drawPlate(enemy: Enemy, isLocked: boolean, primary: string, now: number): number {
    const { ctx } = this;
    const isRec = enemy.mode === 'RECEIVE';
    const labels = enemy.tokens.map((t, i) => (isRec && i >= enemy.tokenIndex ? '?' : t));
    const multi = enemy.tokens.length > 1;
    const glyphFont = `bold ${GLYPH_PX}px ${FONT}`;
    const counterFont = `bold 15px ${FONT}`;

    ctx.font = glyphFont;
    const widths = labels.map(
      (l) => Math.max(ctx.measureText(l).width, GLYPH_PX * 0.6) + CELL_PAD * 2,
    );
    const cellsW = widths.reduce((a, b) => a + b, 0) + CELL_GAP * (labels.length - 1);
    ctx.font = counterFont;
    const counter = `${enemy.tokenIndex}/${enemy.tokens.length}`;
    const counterW = multi ? ctx.measureText(counter).width + 12 : 0;
    const plateW = Math.max(56, cellsW + counterW + 16);
    const plateH = GLYPH_PX + 18;
    const top = -plateH;
    const midY = top + plateH / 2 + 1;

    ctx.fillStyle = 'rgba(2, 8, 5, 0.96)';
    ctx.strokeStyle = isLocked ? AMBER : primary;
    ctx.lineWidth = isLocked ? 3 : 2;
    ctx.beginPath();
    ctx.roundRect(-plateW / 2, top, plateW, plateH, 9);
    ctx.fill();
    ctx.stroke();

    const accent = isRec ? CYAN : GREEN;
    const cellTop = top + 5;
    const cellH = plateH - 10;
    let x = -plateW / 2 + 8;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    labels.forEach((label, i) => {
      const w = widths[i]!;
      const cx = x + w / 2;
      const state = i < enemy.tokenIndex ? 'sent' : i === enemy.tokenIndex ? 'current' : 'pending';
      ctx.font = glyphFont;

      if (state === 'sent') {
        ctx.fillStyle = isRec ? 'rgba(45, 226, 230, 0.16)' : 'rgba(57, 255, 136, 0.16)';
        ctx.beginPath();
        ctx.roundRect(x, cellTop, w, cellH, 6);
        ctx.fill();
        ctx.fillStyle = accent;
        ctx.globalAlpha = 0.8;
        ctx.fillText(label, cx, midY);
        ctx.globalAlpha = 1;
        ctx.strokeStyle = accent;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x + 4, midY);
        ctx.lineTo(x + w - 4, midY);
        ctx.stroke();
      } else if (state === 'current') {
        ctx.fillStyle = isRec ? CYAN : AMBER;
        ctx.beginPath();
        ctx.roundRect(x, cellTop, w, cellH, 6);
        ctx.fill();
        ctx.fillStyle = '#020805';
        ctx.fillText(label, cx, midY);
        if (isLocked && Math.floor(now / 350) % 2 === 0) {
          ctx.fillStyle = isRec ? CYAN : AMBER;
          ctx.fillRect(x + 2, top + plateH + 4, w - 4, 4);
        }
      } else {
        ctx.fillStyle = isRec ? CYAN : '#f4fff8';
        ctx.fillText(label, cx, midY);
      }
      x += w + CELL_GAP;
    });

    if (multi) {
      ctx.font = counterFont;
      ctx.textAlign = 'right';
      ctx.fillStyle = enemy.tokenIndex > 0 ? accent : 'rgba(255,255,255,0.6)';
      ctx.fillText(counter, plateW / 2 - 8, midY);
    }
    return top;
  }
}

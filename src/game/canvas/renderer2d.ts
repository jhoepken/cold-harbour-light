import { MORSE_MAP } from '../../cw/morse';
import type { Enemy } from '../enemy';
import { horizonY, project } from '../projection';
import type { Renderer, RenderView } from '../renderer';

const GREEN = '#39ff88';
const AMBER = '#ffb833';
const RED = '#ff3b5c';
const CYAN = '#2de2e6';
const FONT = '"Share Tech Mono", monospace';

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

    ctx.shadowBlur = 0;
    const plateY = -62;
    const done = enemy.tokens.slice(0, enemy.tokenIndex).join('');
    const cur = enemy.tokens[enemy.tokenIndex] ?? '';
    const rest = enemy.tokens.slice(enemy.tokenIndex + 1).join('');
    const label = isRec
      ? done + '?'.repeat(enemy.tokens.length - enemy.tokenIndex)
      : done + cur + rest;

    ctx.font = `bold 28px ${FONT}`;
    const textW = Math.max(52, ctx.measureText(label).width + 24);
    ctx.fillStyle = 'rgba(4, 12, 8, 0.92)';
    ctx.strokeStyle = isLocked ? AMBER : primary;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(-textW / 2, plateY - 22, textW, 38, 8);
    ctx.fill();
    ctx.stroke();

    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    const startX = -ctx.measureText(label).width / 2;
    ctx.fillStyle = GREEN;
    ctx.fillText(done, startX, plateY - 2);
    const curX = startX + ctx.measureText(done).width;
    if (isRec) {
      ctx.fillStyle = CYAN;
      ctx.fillText(label.slice(done.length), curX, plateY - 2);
    } else {
      ctx.fillStyle = AMBER;
      ctx.fillText(cur, curX, plateY - 2);
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.fillText(rest, curX + ctx.measureText(cur).width, plateY - 2);
    }

    if (!isRec && showHints) {
      ctx.font = `bold 18px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(255, 184, 51, 0.9)';
      ctx.fillText(MORSE_MAP[cur] ?? '', 0, plateY + 30);
    }

    ctx.restore();
  }
}

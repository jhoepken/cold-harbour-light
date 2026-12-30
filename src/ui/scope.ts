/** Amber phosphor oscilloscope showing the live CW signal from an AnalyserNode. */
export class Scope {
  private readonly ctx: CanvasRenderingContext2D;
  private w = 0;
  private h = 0;
  private data: Float32Array<ArrayBuffer> | undefined;

  constructor(private readonly canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D not supported');
    this.ctx = ctx;
  }

  resize(): void {
    const dpr = window.devicePixelRatio || 1;
    this.w = this.canvas.clientWidth;
    this.h = this.canvas.clientHeight;
    this.canvas.width = Math.round(this.w * dpr);
    this.canvas.height = Math.round(this.h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  draw(analyser: AnalyserNode | undefined): void {
    const { ctx, w, h } = this;
    if (w === 0 || h === 0) return;

    // Phosphor persistence
    ctx.fillStyle = 'rgba(13, 10, 4, 0.35)';
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(245, 166, 35, 0.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    for (const f of [0.25, 0.5, 0.75]) {
      ctx.moveTo(w * f, 0);
      ctx.lineTo(w * f, h);
    }
    ctx.stroke();

    let samples: Float32Array | undefined;
    if (analyser) {
      if (!this.data || this.data.length !== analyser.fftSize) {
        this.data = new Float32Array(analyser.fftSize);
      }
      analyser.getFloatTimeDomainData(this.data);
      samples = this.data;
    }

    // Show ~1/4 of the buffer so a few hundred Hz reads as a visible wave.
    const n = samples ? Math.floor(samples.length / 4) : 0;
    let peak = 0;
    if (samples) for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(samples[i]!));
    const gain = peak > 0.001 ? (h * 0.4) / Math.max(peak, 0.15) : 0;

    ctx.strokeStyle = '#ffd27d';
    ctx.lineWidth = 2;
    ctx.shadowColor = '#f5a623';
    ctx.shadowBlur = peak > 0.01 ? 10 : 3;
    ctx.beginPath();
    for (let x = 0; x <= w; x += 1.5) {
      const v = samples && n > 0 ? samples[Math.floor((x / w) * (n - 1))]! * gain : 0;
      const y = h / 2 + (v === 0 ? Math.sin(x * 0.2) * 0.8 : v);
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.shadowBlur = 0;
  }
}

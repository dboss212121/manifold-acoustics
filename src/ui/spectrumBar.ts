import type { EigenMode, EigenSpectrum, ReferenceRatio } from '../math/types';

export interface SpectrumCallbacks {
  onHoverMode: (mode: EigenMode | null) => void;
  onExciteMode: (mode: EigenMode) => void;
}

/**
 * Interactive Eigenmode Spectrum & Chladni Inspector.
 * Displays exact solved Laplace-Beltrami frequency ratios f_k / f_1 alongside
 * analytical reference ticks (Bessel zeros for drums, harmonic integers for strings).
 * Hovering previews the standing wave on the 3D manifold; clicking excites it directly.
 */
export class SpectrumBar {
  private container: HTMLElement;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private readoutEl: HTMLElement;
  private callbacks: SpectrumCallbacks;
  private spectrum: EigenSpectrum | null = null;
  private refs: ReferenceRatio[] = [];
  private hoveredIdx: number | null = null;
  private activeIdx: number | null = null;
  private maxRatio = 3.6;

  constructor(container: HTMLElement, callbacks: SpectrumCallbacks) {
    this.container = container;
    this.callbacks = callbacks;

    this.container.innerHTML = `
      <div class="spectrum-header">
        <div class="spectrum-title">
          <span class="label-mono">EIGENMODE SPECTRUM</span>
          <span class="spectrum-hint">hover to preview Chladni shape · click to excite</span>
        </div>
        <div class="spectrum-readout" id="spectrum-readout">f₁ = 1.000×</div>
      </div>
      <div class="spectrum-canvas-wrap">
        <canvas class="spectrum-canvas" id="spectrum-canvas" aria-label="Eigenmode frequency spectrum"></canvas>
      </div>
    `;

    this.canvas = container.querySelector('#spectrum-canvas') as HTMLCanvasElement;
    this.readoutEl = container.querySelector('#spectrum-readout') as HTMLElement;
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('Could not create spectrum canvas context');
    this.ctx = ctx;

    this.resize = this.resize.bind(this);
    this.onMove = this.onMove.bind(this);
    this.onLeave = this.onLeave.bind(this);
    this.onClick = this.onClick.bind(this);

    window.addEventListener('resize', this.resize);
    this.canvas.addEventListener('pointermove', this.onMove);
    this.canvas.addEventListener('pointerleave', this.onLeave);
    this.canvas.addEventListener('click', this.onClick);

    this.resize();
  }

  destroy(): void {
    window.removeEventListener('resize', this.resize);
    this.canvas.removeEventListener('pointermove', this.onMove);
    this.canvas.removeEventListener('pointerleave', this.onLeave);
    this.canvas.removeEventListener('click', this.onClick);
  }

  update(spectrum: EigenSpectrum, refs: ReferenceRatio[]): void {
    this.spectrum = spectrum;
    this.refs = refs;
    const highest = spectrum.modes.length > 0 ? spectrum.modes[Math.min(18, spectrum.modes.length - 1)].ratio : 3.2;
    this.maxRatio = Math.max(3.3, Math.min(5.2, highest * 1.08));
    this.hoveredIdx = null;
    this.activeIdx = null;
    this.updateReadout(null);
    this.draw();
  }

  resize(): void {
    const wrap = this.canvas.parentElement;
    if (!wrap) return;
    const rect = wrap.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.max(100, Math.floor(rect.width * dpr));
    this.canvas.height = Math.max(40, Math.floor(rect.height * dpr));
    this.draw();
  }

  private ratioToX(ratio: number, padL: number, padR: number, w: number): number {
    const t = (ratio - 0.85) / (this.maxRatio - 0.85);
    return padL + t * (w - padL - padR);
  }

  private findModeAt(xPx: number): number | null {
    if (!this.spectrum) return null;
    const rect = this.canvas.getBoundingClientRect();
    const w = rect.width;
    const padL = 22;
    const padR = 22;
    let best: number | null = null;
    let bestDist = 14;
    for (let i = 0; i < Math.min(28, this.spectrum.modes.length); i++) {
      const mx = this.ratioToX(this.spectrum.modes[i].ratio, padL, padR, w);
      const d = Math.abs(mx - xPx);
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    }
    return best;
  }

  private updateReadout(mode: EigenMode | null): void {
    if (!this.spectrum) return;
    if (mode) {
      this.readoutEl.textContent = `mode #${mode.index + 1} · ${mode.ratio.toFixed(3)}× f₁ · λ=${mode.eigenvalue.toFixed(1)}`;
    } else {
      const shown = this.spectrum.modes.slice(0, 4).map((m) => m.ratio.toFixed(2)).join('  ');
      this.readoutEl.textContent = `${this.spectrum.solveMs.toFixed(0)}ms · ${shown}×`;
    }
  }

  private onMove(e: PointerEvent): void {
    const rect = this.canvas.getBoundingClientRect();
    const idx = this.findModeAt(e.clientX - rect.left);
    if (idx !== this.hoveredIdx) {
      this.hoveredIdx = idx;
      const mode = idx !== null && this.spectrum ? this.spectrum.modes[idx] : null;
      this.canvas.style.cursor = mode ? 'pointer' : 'default';
      this.updateReadout(mode);
      this.callbacks.onHoverMode(mode);
      this.draw();
    }
  }

  private onLeave(): void {
    this.hoveredIdx = null;
    this.updateReadout(null);
    this.callbacks.onHoverMode(null);
    this.draw();
  }

  private onClick(e: MouseEvent): void {
    if (!this.spectrum) return;
    const rect = this.canvas.getBoundingClientRect();
    const idx = this.findModeAt(e.clientX - rect.left);
    if (idx !== null) {
      this.activeIdx = idx;
      const mode = this.spectrum.modes[idx];
      this.callbacks.onExciteMode(mode);
      this.draw();
    }
  }

  private draw(): void {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = this.canvas.width / dpr;
    const h = this.canvas.height / dpr;
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);

    const padL = 22;
    const padR = 22;
    const baseY = h - 18;
    const topY = 10;

    // Subtle baseline axis
    ctx.beginPath();
    ctx.moveTo(padL, baseY);
    ctx.lineTo(w - padR, baseY);
    ctx.strokeStyle = 'rgba(201, 162, 107, 0.24)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Analytical reference ticks (e.g. Bessel zeros or harmonic integers)
    ctx.font = '500 9px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    for (const ref of this.refs) {
      if (ref.ratio > this.maxRatio) continue;
      const x = this.ratioToX(ref.ratio, padL, padR, w);
      ctx.beginPath();
      ctx.setLineDash([2, 3]);
      ctx.moveTo(x, topY);
      ctx.lineTo(x, baseY + 3);
      ctx.strokeStyle = 'rgba(77, 168, 160, 0.34)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(138, 184, 179, 0.72)';
      ctx.fillText(ref.label, x, h - 5);
    }

    // Solved eigenmode spectral bars
    if (this.spectrum) {
      const modes = this.spectrum.modes;
      for (let i = 0; i < Math.min(28, modes.length); i++) {
        const mode = modes[i];
        if (mode.ratio > this.maxRatio) continue;
        const x = this.ratioToX(mode.ratio, padL, padR, w);
        const amp = Math.max(0.24, Math.min(1, 0.96 / Math.pow(i * 0.22 + 1, 0.62)));
        const barH = amp * (baseY - topY - 4);
        const isHot = i === this.hoveredIdx || i === this.activeIdx;

        ctx.beginPath();
        ctx.moveTo(x, baseY);
        ctx.lineTo(x, baseY - barH);
        ctx.strokeStyle = isHot ? '#E5B16C' : i === 0 ? '#D96B43' : 'rgba(217, 107, 67, 0.74)';
        ctx.lineWidth = isHot ? 3.5 : i === 0 ? 3 : 2;
        ctx.lineCap = 'round';
        ctx.stroke();

        // Top dot cap
        ctx.beginPath();
        ctx.arc(x, baseY - barH, isHot ? 3.2 : 1.8, 0, Math.PI * 2);
        ctx.fillStyle = isHot ? '#F3DEC0' : '#E5B16C';
        ctx.fill();
      }
    }

    ctx.restore();
  }
}

import type { ManifoldMesh } from '../math/types';

export type InteractionTool = 'strike' | 'bow' | 'damp' | 'orbit';
export type ProjectionMode = '3d' | 'flat';

export interface ManifoldCanvasCallbacks {
  onStrike: (vertexIdx: number, velocity: number) => void;
  onBow: (active: boolean, vertexIdx: number, velocity: number) => void;
  onDamp: (active: boolean, vertexIdx: number) => void;
  onHoverVertex?: (vertexIdx: number | null) => void;
}

interface ProjectedVertex {
  sx: number;
  sy: number;
  z: number;
  wx: number;
  wy: number;
  wz: number;
}

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * High-DPI 3D/2D Manifold Renderer with:
 * - Trackball orbit camera + subtle auto-drift when idle
 * - Real-time wave displacement along surface normals
 * - Bipolar mineral shading:
 *     rest: deep obsidian slate
 *     +crest: copper-vermilion (#D96B43)
 *     -trough: mineral teal (#4DA8A0)
 * - Eigenmode standing-wave preview overlay (Chladni contours)
 * - Accurate vertex picking for Strike / Bow / Damp directly on the surface
 */
export class ManifoldCanvas {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private callbacks: ManifoldCanvasCallbacks;
  private mesh: ManifoldMesh | null = null;
  private displacement = new Float32Array(0);
  private previewShape: Float32Array | null = null;
  private previewPhase = 0;
  private phase4D = 0;

  private yaw = 0.62;
  private pitch = 0.56;
  private zoom = 1.0;
  private projection: ProjectionMode = '3d';
  private projectionBlend = 0; // 0 = 3d, 1 = flat
  private tool: InteractionTool = 'strike';
  private autoDrift = true;

  private width = 800;
  private height = 600;
  private dpr = 1;
  private projected: ProjectedVertex[] = [];
  private hoveredVertex: number | null = null;
  private activePointerVertex: number | null = null;
  private activeRipples: { vertex: number; age: number }[] = [];

  private isDragging = false;
  private dragButton = 0;
  private lastX = 0;
  private lastY = 0;
  private lastInteractionTime = 0;
  private rafId = 0;
  private lastFrameTime = 0;
  private strikeGlow = 0;

  private onContextMenu: (e: MouseEvent) => void;

  constructor(canvas: HTMLCanvasElement, callbacks: ManifoldCanvasCallbacks) {
    this.canvas = canvas;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Could not initialize 2D canvas context');
    this.ctx = context;
    this.callbacks = callbacks;

    this.resize = this.resize.bind(this);
    this.onPointerDown = this.onPointerDown.bind(this);
    this.onPointerMove = this.onPointerMove.bind(this);
    this.onPointerUp = this.onPointerUp.bind(this);
    this.onWheel = this.onWheel.bind(this);
    this.onContextMenu = (e: MouseEvent) => e.preventDefault();
    this.loop = this.loop.bind(this);

    window.addEventListener('resize', this.resize);
    this.canvas.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    this.canvas.addEventListener('wheel', this.onWheel, { passive: false });
    this.canvas.addEventListener('contextmenu', this.onContextMenu);

    this.resize();
    this.lastFrameTime = performance.now();
    this.rafId = requestAnimationFrame(this.loop);
  }

  destroy(): void {
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.resize);
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    this.canvas.removeEventListener('wheel', this.onWheel);
    this.canvas.removeEventListener('contextmenu', this.onContextMenu);
  }

  resize(): void {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const rect = parent.getBoundingClientRect();
    this.width = Math.max(200, Math.floor(rect.width));
    this.height = Math.max(200, Math.floor(rect.height));
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.floor(this.width * this.dpr);
    this.canvas.height = Math.floor(this.height * this.dpr);
  }

  setMesh(mesh: ManifoldMesh): void {
    this.mesh = mesh;
    if (this.displacement.length !== mesh.vertexCount) {
      this.displacement = new Float32Array(mesh.vertexCount);
    } else {
      this.displacement.fill(0);
    }
    this.projected = new Array(mesh.vertexCount);
    for (let i = 0; i < mesh.vertexCount; i++) {
      this.projected[i] = { sx: 0, sy: 0, z: 0, wx: 0, wy: 0, wz: 0 };
    }
    this.hoveredVertex = null;
    this.previewShape = null;
  }

  setDisplacement(u: Float32Array): void {
    if (!this.mesh || u.length !== this.mesh.vertexCount) return;
    this.displacement.set(u);
  }

  triggerVisualRipple(vertexIdx: number): void {
    if (!this.mesh) return;
    const idx = Math.max(0, Math.min(this.mesh.vertexCount - 1, vertexIdx));
    this.activeRipples.push({ vertex: idx, age: 0 });
    this.strikeGlow = Math.min(1, this.strikeGlow + 0.55);
  }

  setPreviewMode(shape: Float32Array | null): void {
    this.previewShape = shape;
  }

  setTool(tool: InteractionTool): void {
    this.tool = tool;
    this.canvas.style.cursor =
      tool === 'orbit' ? 'grab' : tool === 'damp' ? 'cell' : tool === 'bow' ? 'crosshair' : 'pointer';
  }

  setProjection(mode: ProjectionMode): void {
    this.projection = mode;
  }

  resetCamera(): void {
    this.yaw = 0.62;
    this.pitch = this.projection === 'flat' ? 1.38 : 0.56;
    this.zoom = 1.0;
  }

  private getCanvasPoint(e: PointerEvent): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  private pickVertex(x: number, y: number): number | null {
    if (!this.mesh || this.projected.length === 0) return null;
    let bestIdx: number | null = null;
    let bestScore = Infinity;
    const maxDist = Math.min(this.width, this.height) * 0.14;

    for (let i = 0; i < this.mesh.vertexCount; i++) {
      const p = this.projected[i];
      const dist = Math.hypot(p.sx - x, p.sy - y);
      if (dist < maxDist) {
        // Prefer closer screen hit, tie-break with front-most z
        const score = dist + (p.z + 2) * 3.5;
        if (score < bestScore) {
          bestScore = score;
          bestIdx = i;
        }
      }
    }
    return bestIdx;
  }

  private onPointerDown(e: PointerEvent): void {
    const pt = this.getCanvasPoint(e);
    this.lastX = pt.x;
    this.lastY = pt.y;
    this.lastInteractionTime = performance.now();
    this.dragButton = e.button;
    this.isDragging = true;

    const wantsOrbit = this.tool === 'orbit' || e.button === 2 || e.shiftKey;
    if (wantsOrbit) {
      this.canvas.style.cursor = 'grabbing';
      return;
    }

    const vIdx = this.pickVertex(pt.x, pt.y);
    if (vIdx === null) {
      // Clicking empty space orbits naturally
      this.dragButton = 2;
      return;
    }
    this.activePointerVertex = vIdx;

    if (this.tool === 'strike') {
      this.triggerVisualRipple(vIdx);
      this.callbacks.onStrike(vIdx, 0.92);
    } else if (this.tool === 'bow') {
      this.callbacks.onBow(true, vIdx, 0.9);
    } else if (this.tool === 'damp') {
      this.callbacks.onDamp(true, vIdx);
    }
  }

  private onPointerMove(e: PointerEvent): void {
    const pt = this.getCanvasPoint(e);
    const dx = pt.x - this.lastX;
    const dy = pt.y - this.lastY;
    this.lastX = pt.x;
    this.lastY = pt.y;

    if (this.isDragging && (this.tool === 'orbit' || this.dragButton === 2 || e.shiftKey)) {
      this.yaw += dx * 0.0085;
      this.pitch = Math.max(-1.45, Math.min(1.48, this.pitch + dy * 0.0075));
      this.lastInteractionTime = performance.now();
      return;
    }

    const vIdx = this.pickVertex(pt.x, pt.y);
    if (vIdx !== this.hoveredVertex) {
      this.hoveredVertex = vIdx;
      this.callbacks.onHoverVertex?.(vIdx);
    }

    if (this.isDragging && vIdx !== null) {
      this.lastInteractionTime = performance.now();
      this.activePointerVertex = vIdx;
      const speed = Math.min(1.2, Math.hypot(dx, dy) / 22);
      if (this.tool === 'bow') {
        this.callbacks.onBow(true, vIdx, Math.max(0.45, speed + 0.35));
      } else if (this.tool === 'damp') {
        this.callbacks.onDamp(true, vIdx);
      } else if (this.tool === 'strike' && Math.hypot(dx, dy) > 6) {
        this.triggerVisualRipple(vIdx);
        this.callbacks.onStrike(vIdx, Math.max(0.3, speed * 0.6));
      }
    }
  }

  private onPointerUp(): void {
    if (!this.isDragging) return;
    this.isDragging = false;
    if (this.tool === 'orbit') this.canvas.style.cursor = 'grab';
    if (this.tool === 'bow') this.callbacks.onBow(false, this.activePointerVertex ?? 0, 0);
    if (this.tool === 'damp') this.callbacks.onDamp(false, this.activePointerVertex ?? 0);
    this.activePointerVertex = null;
  }

  private onWheel(e: WheelEvent): void {
    e.preventDefault();
    this.zoom = Math.max(0.68, Math.min(1.65, this.zoom * (e.deltaY > 0 ? 0.93 : 1.07)));
  }

  private loop(now: number): void {
    const dt = Math.min(0.05, (now - this.lastFrameTime) / 1000);
    this.lastFrameTime = now;

    // Gentle auto-drift when idle in 3D mode
    if (this.autoDrift && !this.isDragging && this.projection === '3d' && now - this.lastInteractionTime > 2600) {
      this.yaw += dt * 0.14;
    }

    // Smoothly blend between 3D immersion and flat projection
    const targetBlend = this.projection === 'flat' ? 1 : 0;
    this.projectionBlend = lerp(this.projectionBlend, targetBlend, Math.min(1, dt * 6));
    const targetPitch = this.projection === 'flat' ? 1.42 : this.pitch;
    const effPitch = this.projection === 'flat' ? lerp(this.pitch, targetPitch, this.projectionBlend * 0.95) : this.pitch;

    this.previewPhase += dt * 4.4;
    if (this.projection === '3d') {
      this.phase4D += dt * 0.36;
    }
    this.strikeGlow = Math.max(0, this.strikeGlow - dt * 1.8);

    // Advance click ripples
    for (let i = this.activeRipples.length - 1; i >= 0; i--) {
      this.activeRipples[i].age += dt;
      if (this.activeRipples[i].age > 0.75) this.activeRipples.splice(i, 1);
    }

    this.render(effPitch);
    this.rafId = requestAnimationFrame(this.loop);
  }

  private render(effPitch: number): void {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // Warm obsidian radial studio backdrop (no neon, no grid lines)
    const bgGrad = ctx.createRadialGradient(w * 0.5, h * 0.44, 20, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
    bgGrad.addColorStop(0, '#1C1B19');
    bgGrad.addColorStop(0.55, '#131312');
    bgGrad.addColorStop(1, '#0C0C0B');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    // Subtle warm brass halo beneath the instrument when excited
    if (this.strikeGlow > 0.01) {
      const glow = ctx.createRadialGradient(w * 0.5, h * 0.5, 10, w * 0.5, h * 0.5, Math.min(w, h) * 0.42);
      glow.addColorStop(0, `rgba(217, 107, 67, ${0.14 * this.strikeGlow})`);
      glow.addColorStop(1, 'rgba(217, 107, 67, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);
    }

    if (!this.mesh) {
      ctx.restore();
      return;
    }

    const mesh = this.mesh;
    const N = mesh.vertexCount;
    const cosY = Math.cos(this.yaw);
    const sinY = Math.sin(this.yaw);
    const cosP = Math.cos(effPitch);
    const sinP = Math.sin(effPitch);
    const scaleBase = Math.min(w, h) * 0.36 * this.zoom;
    const camDist = 3.6;
    const cx = w * 0.5;
    const cy = h * 0.5;

    const previewAmp = this.previewShape ? Math.sin(this.previewPhase) * 0.24 : 0;
    const isTesseract4D = mesh.id === 'tesseract' && !!mesh.positions4D;
    const aXW = this.phase4D + mesh.warp * Math.PI * 1.1;
    const aYW = this.phase4D * 0.62;
    const caXW = Math.cos(aXW);
    const saXW = Math.sin(aXW);
    const caYW = Math.cos(aYW);
    const saYW = Math.sin(aYW);

    // 1. Project vertices with live wave / eigenmode displacement
    for (let i = 0; i < N; i++) {
      let bx0 = mesh.positions[i * 3];
      let by0 = mesh.positions[i * 3 + 1];
      let bz0 = mesh.positions[i * 3 + 2];
      let nx0 = mesh.normals[i * 3];
      let ny0 = mesh.normals[i * 3 + 1];
      let nz0 = mesh.normals[i * 3 + 2];

      if (isTesseract4D && mesh.positions4D) {
        const x4 = mesh.positions4D[i * 4];
        const y4 = mesh.positions4D[i * 4 + 1];
        const z4 = mesh.positions4D[i * 4 + 2];
        const w4 = mesh.positions4D[i * 4 + 3];
        // XW then YW 4D rotation (classic hypercube inside-out turn!)
        const rx4 = x4 * caXW - w4 * saXW;
        const rw1 = x4 * saXW + w4 * caXW;
        const ry4 = y4 * caYW - rw1 * saYW;
        const rw2 = y4 * saYW + rw1 * caYW;
        const p4 = 2.45 / Math.max(1.05, 2.45 - rw2);
        bx0 = rx4 * p4 * 0.92;
        by0 = ry4 * p4 * 0.92;
        bz0 = z4 * p4 * 0.92;
        const rLen = Math.hypot(bx0, by0, bz0) || 1;
        nx0 = bx0 / rLen;
        ny0 = by0 / rLen;
        nz0 = bz0 / rLen;
      }

      const bx = lerp(bx0, mesh.flatPositions[i * 3], this.projectionBlend);
      const by = lerp(by0, mesh.flatPositions[i * 3 + 1], this.projectionBlend);
      const bz = lerp(bz0, mesh.flatPositions[i * 3 + 2], this.projectionBlend);

      const uVal = this.displacement[i] || 0;
      const modeVal = this.previewShape ? this.previewShape[i] * previewAmp : 0;
      const dispScale = isTesseract4D ? 0.24 : 0.36;
      const disp = Math.max(-0.55, Math.min(0.55, uVal * dispScale + modeVal));

      const nx = lerp(nx0, 0, this.projectionBlend);
      const ny = lerp(ny0, 1, this.projectionBlend);
      const nz = lerp(nz0, 0, this.projectionBlend);

      const wx = bx + nx * disp;
      const wy = by + ny * disp;
      const wz = bz + nz * disp;

      // Rotate around Y then X
      const rx = wx * cosY - wz * sinY;
      const rz1 = wx * sinY + wz * cosY;
      const ry = wy * cosP - rz1 * sinP;
      const rz = wy * sinP + rz1 * cosP;

      const persp = camDist / Math.max(0.8, camDist + rz);
      const sx = cx + rx * scaleBase * persp;
      const sy = cy - ry * scaleBase * persp;

      this.projected[i].sx = sx;
      this.projected[i].sy = sy;
      this.projected[i].z = rz;
      this.projected[i].wx = rx;
      this.projected[i].wy = ry;
      this.projected[i].wz = rz;
    }

    // Dispatch specialized renderer per manifold family
    if (mesh.id === 'non-newtonian-strings') {
      this.drawFluidStrings(ctx, mesh, previewAmp);
    } else if (mesh.id === 'tesseract') {
      this.drawTesseract(ctx, mesh);
    } else {
      this.drawShadedMesh(ctx, mesh, previewAmp);
      if (mesh.id === 'wormhole' && mesh.throatRing && mesh.throatRing.length > 0) {
        this.drawClosedRing(ctx, mesh.throatRing, 'rgba(229, 177, 108, 0.85)', 2.1);
      }
      if (mesh.id === 'sierpinski' && mesh.cornerVertices) {
        for (const vi of mesh.cornerVertices) {
          const p = this.projected[vi];
          if (!p) continue;
          ctx.beginPath();
          ctx.arc(p.sx, p.sy, 4.2, 0, Math.PI * 2);
          ctx.fillStyle = '#C9A26B';
          ctx.fill();
          ctx.strokeStyle = '#131312';
          ctx.lineWidth = 1.3;
          ctx.stroke();
        }
      }
    }

    // Draw contact pickup rings (L = copper, R = teal)
    const [pL, pR] = mesh.pickups;
    this.drawPickupMarker(ctx, pL, '#D96B43', 'L');
    this.drawPickupMarker(ctx, pR, '#4DA8A0', 'R');

    // Draw active ripples
    for (const rip of this.activeRipples) {
      const p = this.projected[rip.vertex];
      if (!p) continue;
      const t = rip.age / 0.75;
      const radius = 8 + t * 52;
      ctx.beginPath();
      ctx.arc(p.sx, p.sy, radius, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(229, 177, 108, ${(1 - t) * 0.75})`;
      ctx.lineWidth = 1.8 * (1 - t * 0.6);
      ctx.stroke();
    }

    // Draw hovered target reticle
    if (this.hoveredVertex !== null && this.tool !== 'orbit') {
      const p = this.projected[this.hoveredVertex];
      if (p) {
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, 7, 0, Math.PI * 2);
        ctx.strokeStyle = this.tool === 'damp' ? '#4DA8A0' : '#E5B16C';
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  private sampleFieldColor(val: number, shade: number, isBackface: boolean): string {
    // Bipolar mineral ramp:
    //   -1: mineral teal (77, 168, 160)
    //    0: warm obsidian bronze-slate (46, 44, 41)
    //   +1: copper-vermilion (217, 107, 67)
    const mag = Math.min(1, Math.abs(val));
    const baseR = 56, baseG = 52, baseB = 47;
    let r: number, g: number, b: number;
    if (val >= 0) {
      r = lerp(baseR, 217, mag);
      g = lerp(baseG, 107, mag);
      b = lerp(baseB, 67, mag);
    } else {
      r = lerp(baseR, 77, mag);
      g = lerp(baseG, 168, mag);
      b = lerp(baseB, 160, mag);
    }
    const backDim = isBackface ? 0.78 : 1.0;
    const lit = (0.56 + 0.72 * shade) * backDim;
    const fr = Math.min(255, Math.round(r * lit + shade * 14));
    const fg = Math.min(255, Math.round(g * lit + shade * 10));
    const fb = Math.min(255, Math.round(b * lit + shade * 6));
    return `rgb(${fr},${fg},${fb})`;
  }

  private drawShadedMesh(ctx: CanvasRenderingContext2D, mesh: ManifoldMesh, _previewAmp: number): void {
    const faceCount = mesh.faces.length;
    const sorted = new Array<{ fi: number; depth: number }>(faceCount);
    for (let f = 0; f < faceCount; f++) {
      const idx = mesh.faces[f].indices;
      let zSum = 0;
      for (let k = 0; k < idx.length; k++) zSum += this.projected[idx[k]].z;
      sorted[f] = { fi: f, depth: zSum / idx.length };
    }
    // Painter's algorithm: farthest first
    sorted.sort((a, b) => b.depth - a.depth);

    const lx = 0.42;
    const ly = 0.74;
    const lz = -0.52;

    for (let s = 0; s < faceCount; s++) {
      const idx = mesh.faces[sorted[s].fi].indices;
      const p0 = this.projected[idx[0]];
      const p1 = this.projected[idx[1]];
      const p2 = this.projected[idx[2]];

      // Face normal in camera space
      const ax = p1.wx - p0.wx;
      const ay = p1.wy - p0.wy;
      const az = p1.wz - p0.wz;
      const bx = p2.wx - p0.wx;
      const by = p2.wy - p0.wy;
      const bz = p2.wz - p0.wz;
      let nx = ay * bz - az * by;
      let ny = az * bx - ax * bz;
      let nz = ax * by - ay * bx;
      const nLen = Math.hypot(nx, ny, nz) || 1;
      nx /= nLen; ny /= nLen; nz /= nLen;
      const isBackface = nz > 0;
      if (isBackface) { nx = -nx; ny = -ny; nz = -nz; }

      const ndotl = clamp01(nx * lx + ny * ly + nz * lz);
      const spec = Math.pow(clamp01(nz * 0.65 + ny * 0.55), 8) * 0.28;
      const shade = ndotl * 0.85 + spec;

      // Field value for mineral color
      let fieldVal = 0;
      for (let k = 0; k < idx.length; k++) {
        const vi = idx[k];
        if (this.previewShape) {
          fieldVal += this.previewShape[vi];
        } else {
          fieldVal += (this.displacement[vi] || 0) * 1.65;
        }
      }
      fieldVal /= idx.length;

      ctx.beginPath();
      ctx.moveTo(p0.sx, p0.sy);
      for (let k = 1; k < idx.length; k++) {
        const pk = this.projected[idx[k]];
        ctx.lineTo(pk.sx, pk.sy);
      }
      ctx.closePath();

      ctx.fillStyle = this.sampleFieldColor(fieldVal, shade, isBackface);
      ctx.fill();

      // Subtle topographic brass wireframe hairline
      const edgeAlpha = this.previewShape ? 0.14 : 0.22;
      ctx.strokeStyle =
        Math.abs(fieldVal) > 0.22
          ? `rgba(229, 198, 152, ${edgeAlpha + 0.12})`
          : `rgba(182, 165, 138, ${edgeAlpha})`;
      ctx.lineWidth = 0.65;
      ctx.stroke();

      // Highlight clamped Dirichlet rims on drums and wormhole mouths
      if (mesh.id === 'hyperbolic-drum' || mesh.id === 'wormhole') {
        const anyFixed = idx.some((vi) => mesh.fixed[vi] === 1);
        if (anyFixed) {
          ctx.beginPath();
          for (let k = 0; k < idx.length; k++) {
            const a = idx[k];
            const b = idx[(k + 1) % idx.length];
            if (mesh.fixed[a] && mesh.fixed[b]) {
              ctx.moveTo(this.projected[a].sx, this.projected[a].sy);
              ctx.lineTo(this.projected[b].sx, this.projected[b].sy);
            }
          }
          ctx.strokeStyle = 'rgba(201, 162, 107, 0.72)';
          ctx.lineWidth = 2.0;
          ctx.stroke();
        }
      }
    }
  }

  private drawClosedRing(ctx: CanvasRenderingContext2D, ring: number[], color: string, lineWidth: number): void {
    if (ring.length < 2) return;
    ctx.beginPath();
    for (let i = 0; i < ring.length; i++) {
      const p = this.projected[ring[i]];
      if (i === 0) ctx.moveTo(p.sx, p.sy);
      else ctx.lineTo(p.sx, p.sy);
    }
    ctx.closePath();
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }

  private drawTesseract(ctx: CanvasRenderingContext2D, mesh: ManifoldMesh): void {
    const beamEdges = mesh.beamEdges || [];
    if (beamEdges.length === 0) return;

    // Painter's sort: farthest strut segments drawn first
    const sorted = beamEdges.map(([a, b]) => ({
      a,
      b,
      depth: 0.5 * (this.projected[a].z + this.projected[b].z),
    }));
    sorted.sort((x, y) => y.depth - x.depth);

    ctx.lineCap = 'round';
    for (let i = 0; i < sorted.length; i++) {
      const { a, b, depth } = sorted[i];
      const pa = this.projected[a];
      const pb = this.projected[b];

      const va = this.previewShape ? this.previewShape[a] : (this.displacement[a] || 0) * 1.9;
      const vb = this.previewShape ? this.previewShape[b] : (this.displacement[b] || 0) * 1.9;
      const avg = 0.5 * (va + vb);
      const mag = Math.min(1, Math.abs(avg));

      // Depth attenuation keeps front 4D struts bright and back struts atmospheric
      const depthFade = Math.max(0.32, Math.min(1, 0.78 - depth * 0.24));
      let r: number, g: number, bCol: number;
      if (avg >= 0) {
        r = Math.round(lerp(182, 232, mag));
        g = Math.round(lerp(154, 114, mag));
        bCol = Math.round(lerp(116, 72, mag));
      } else {
        r = Math.round(lerp(168, 77, mag));
        g = Math.round(lerp(150, 178, mag));
        bCol = Math.round(lerp(118, 168, mag));
      }

      const alpha = Math.min(1, depthFade * (0.62 + 0.38 * mag));
      const width = Math.max(1.2, (2.1 + mag * 2.2) * (0.72 + depthFade * 0.45));

      ctx.beginPath();
      ctx.moveTo(pa.sx, pa.sy);
      ctx.lineTo(pb.sx, pb.sy);
      ctx.strokeStyle = `rgba(${r},${g},${bCol},${alpha.toFixed(3)})`;
      ctx.lineWidth = width;
      ctx.stroke();

      // Soft warm glow core on excited struts
      if (mag > 0.25) {
        ctx.strokeStyle = `rgba(255, 235, 200, ${(mag * 0.32 * depthFade).toFixed(3)})`;
        ctx.lineWidth = width * 0.42;
        ctx.stroke();
      }
    }

    // Draw the 16 4-way hypercube corners sorted by depth
    const corners = (mesh.cornerVertices || []).map((vi) => ({
      vi,
      z: this.projected[vi].z,
    }));
    corners.sort((x, y) => y.z - x.z);

    for (const { vi, z } of corners) {
      const p = this.projected[vi];
      const v = this.previewShape ? this.previewShape[vi] : (this.displacement[vi] || 0) * 1.9;
      const mag = Math.min(1, Math.abs(v));
      const rad = Math.max(3.0, (4.2 + mag * 2.8) * Math.max(0.7, 1.05 - z * 0.14));

      ctx.beginPath();
      ctx.arc(p.sx, p.sy, rad, 0, Math.PI * 2);
      ctx.fillStyle = mag > 0.18 ? (v > 0 ? '#E67D52' : '#58BDB4') : '#C9A26B';
      ctx.fill();
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = '#131312';
      ctx.stroke();
    }
  }

  private drawFluidStrings(ctx: CanvasRenderingContext2D, mesh: ManifoldMesh, _previewAmp: number): void {
    const groups = mesh.stringGroups || [];
    if (groups.length === 0) return;

    // Draw subtle bridge bars connecting string endpoints
    const first = groups[0];
    const last = groups[groups.length - 1];
    for (const endIdx of [0, first.length - 1]) {
      const pa = this.projected[first[endIdx]];
      const pb = this.projected[last[endIdx]];
      ctx.beginPath();
      ctx.moveTo(pa.sx, pa.sy);
      ctx.lineTo(pb.sx, pb.sy);
      ctx.strokeStyle = 'rgba(201, 162, 107, 0.65)';
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.stroke();
    }

    // Draw each vibrating string with thickness & mineral glow reflecting velocity/amplitude
    for (let s = 0; s < groups.length; s++) {
      const grp = groups[s];
      let peak = 0;
      for (let k = 0; k < grp.length; k++) {
        const vi = grp[k];
        const v = this.previewShape ? Math.abs(this.previewShape[vi]) : Math.abs(this.displacement[vi] || 0) * 1.8;
        if (v > peak) peak = v;
      }

      // Soft shadow beneath string
      ctx.beginPath();
      for (let k = 0; k < grp.length; k++) {
        const p = this.projected[grp[k]];
        if (k === 0) ctx.moveTo(p.sx, p.sy + 18);
        else ctx.lineTo(p.sx, p.sy + 18);
      }
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)';
      ctx.lineWidth = 5;
      ctx.stroke();

      // Main luminous string
      ctx.beginPath();
      for (let k = 0; k < grp.length; k++) {
        const p = this.projected[grp[k]];
        if (k === 0) ctx.moveTo(p.sx, p.sy);
        else ctx.lineTo(p.sx, p.sy);
      }
      const glow = Math.min(1, peak);
      const r = Math.round(lerp(188, 232, glow));
      const g = Math.round(lerp(168, 128, glow));
      const b = Math.round(lerp(132, 82, glow));
      ctx.strokeStyle = `rgb(${r},${g},${b})`;
      ctx.lineWidth = Math.max(1.8, 3.6 - s * 0.25 + glow * 1.6);
      ctx.lineCap = 'round';
      ctx.stroke();

      // Nodes highlight
      for (let k = 1; k < grp.length - 1; k += 3) {
        const vi = grp[k];
        const val = this.previewShape ? this.previewShape[vi] : (this.displacement[vi] || 0) * 1.8;
        if (Math.abs(val) > 0.14) {
          const p = this.projected[vi];
          ctx.beginPath();
          ctx.arc(p.sx, p.sy, 2.2 + Math.min(2.5, Math.abs(val) * 2), 0, Math.PI * 2);
          ctx.fillStyle = val > 0 ? 'rgba(217, 107, 67, 0.85)' : 'rgba(77, 168, 160, 0.85)';
          ctx.fill();
        }
      }
    }
  }

  private drawPickupMarker(ctx: CanvasRenderingContext2D, vIdx: number, color: string, label: string): void {
    const p = this.projected[vIdx];
    if (!p) return;
    ctx.beginPath();
    ctx.arc(p.sx, p.sy, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = '#131312';
    ctx.stroke();

    ctx.font = '600 9px "IBM Plex Mono", monospace';
    ctx.fillStyle = 'rgba(237, 232, 223, 0.82)';
    ctx.textAlign = 'center';
    ctx.fillText(label, p.sx, p.sy - 8);
  }
}

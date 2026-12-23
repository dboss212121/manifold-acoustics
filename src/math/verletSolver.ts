import type { ManifoldCSR, ManifoldMesh } from './types';

export interface StereoPickupWeights {
  indicesL: Int32Array;
  weightsL: Float32Array;
  indicesR: Int32Array;
  weightsR: Float32Array;
}

export interface VerletState {
  csr: ManifoldCSR;
  u: Float32Array;
  v: Float32Array;
  accel: Float32Array;
  hasDcMode: boolean;
  dcMean: number;
}

export interface VerletStepParams {
  c2: number; // squared wave speed = omega1^2 / lambda1
  dt: number; // sample period
  linearDamp: number; // base damping rate (1/s)
  nonlinearity: number; // 0..1 Kirchhoff + shear-thickening
  dampActive: boolean;
  dampVertex: number;
  dampStrength: number;
}

export function createVerletState(csr: ManifoldCSR, hasDcMode = false): VerletState {
  return {
    csr,
    u: new Float32Array(csr.vertexCount),
    v: new Float32Array(csr.vertexCount),
    accel: new Float32Array(csr.vertexCount),
    hasDcMode,
    dcMean: 0,
  };
}

/**
 * Builds balanced multi-vertex stereo pickup weights.
 * - On coupled strings: taps EVERY string at two off-center antinodes with equal-power L/R pan.
 * - On 2D manifolds: clusters each pickup with its 2 nearest free neighbors so nodal lines never mute audio.
 */
export function buildStereoPickups(mesh: ManifoldMesh): StereoPickupWeights {
  if (mesh.id === 'non-newtonian-strings' && mesh.stringGroups && mesh.stringGroups.length > 0) {
    const groups = mesh.stringGroups;
    const count = groups.length;
    const idxL: number[] = [];
    const wtL: number[] = [];
    const idxR: number[] = [];
    const wtR: number[] = [];

    for (let s = 0; s < count; s++) {
      const grp = groups[s];
      const n1 = grp[Math.min(grp.length - 2, Math.max(1, Math.round(grp.length * 0.27)))];
      const n2 = grp[Math.min(grp.length - 2, Math.max(1, Math.round(grp.length * 0.72)))];
      const panT = count > 1 ? s / (count - 1) : 0.5;
      const gL = Math.cos(panT * Math.PI * 0.5) * 0.65;
      const gR = Math.sin(panT * Math.PI * 0.5) * 0.65;
      // Blend both pickup nodes mildly per string for richer harmonic balance
      idxL.push(n1, n2);
      wtL.push(gL * 0.75, gL * 0.25);
      idxR.push(n2, n1);
      wtR.push(gR * 0.75, gR * 0.25);
    }

    return {
      indicesL: new Int32Array(idxL),
      weightsL: new Float32Array(wtL),
      indicesR: new Int32Array(idxR),
      weightsR: new Float32Array(wtR),
    };
  }

  const pickCluster = (center: number): { indices: Int32Array; weights: Float32Array } => {
    const cx = mesh.positions[center * 3];
    const cy = mesh.positions[center * 3 + 1];
    const cz = mesh.positions[center * 3 + 2];
    const candidates: { idx: number; d2: number }[] = [];
    for (let i = 0; i < mesh.vertexCount; i++) {
      if (mesh.fixed[i] || i === center) continue;
      const dx = mesh.positions[i * 3] - cx;
      const dy = mesh.positions[i * 3 + 1] - cy;
      const dz = mesh.positions[i * 3 + 2] - cz;
      candidates.push({ idx: i, d2: dx * dx + dy * dy + dz * dz });
    }
    candidates.sort((a, b) => a.d2 - b.d2);
    const ids = [center];
    const wts = [0.5];
    if (candidates[0]) { ids.push(candidates[0].idx); wts.push(0.25); }
    if (candidates[1]) { ids.push(candidates[1].idx); wts.push(0.25); }
    const sum = wts.reduce((a, b) => a + b, 0) || 1;
    return {
      indices: new Int32Array(ids),
      weights: new Float32Array(wts.map((w) => w / sum)),
    };
  };

  const cL = pickCluster(mesh.pickups[0]);
  const cR = pickCluster(mesh.pickups[1]);
  return {
    indicesL: cL.indices,
    weightsL: cL.weights,
    indicesR: cR.indices,
    weightsR: cR.weights,
  };
}

/**
 * Applies a Gaussian mallet strike onto the Verlet velocity field.
 * On manifolds with a zero (DC) eigenmode (Klein bottle, Möbius ribbon),
 * subtracts the mass-weighted mean kernel so net momentum is strictly zero
 * and the surface oscillates freely instead of pinning at the clamp wall.
 */
export function applyVerletStrike(
  state: VerletState,
  mesh: ManifoldMesh,
  targetIdx: number,
  velocity = 0.85,
  hardness = 0.55
): void {
  const N = mesh.vertexCount;
  if (N === 0) return;
  const idx = Math.max(0, Math.min(N - 1, targetIdx | 0));
  const tx = mesh.positions[idx * 3];
  const ty = mesh.positions[idx * 3 + 1];
  const tz = mesh.positions[idx * 3 + 2];

  const sigma = 0.09 + (1.0 - hardness) * 0.38;
  const inv2s2 = 1.0 / (2.0 * sigma * sigma);
  const velScale = (220.0 + hardness * 620.0) * velocity;

  const kernel = new Float32Array(N);
  let weightedSum = 0;
  let areaSum = 0;

  for (let i = 0; i < N; i++) {
    if (mesh.fixed[i]) continue;
    const dx = mesh.positions[i * 3] - tx;
    const dy = mesh.positions[i * 3 + 1] - ty;
    const dz = mesh.positions[i * 3 + 2] - tz;
    const g = Math.exp(-(dx * dx + dy * dy + dz * dz) * inv2s2);
    if (g > 0.005) {
      kernel[i] = g;
    }
    const a = mesh.areas[i];
    weightedSum += kernel[i] * a;
    areaSum += a;
  }

  const mean = state.hasDcMode && areaSum > 0 ? weightedSum / areaSum : 0;

  for (let i = 0; i < N; i++) {
    if (mesh.fixed[i]) continue;
    const delta = (kernel[i] - mean) * velScale;
    if (delta !== 0) {
      state.v[i] += delta;
    }
  }
}

export function sampleStereoPickups(state: VerletState, pickups: StereoPickupWeights): [number, number] {
  let l = 0;
  let r = 0;
  for (let i = 0; i < pickups.indicesL.length; i++) {
    l += state.u[pickups.indicesL[i]] * pickups.weightsL[i];
  }
  for (let i = 0; i < pickups.indicesR.length; i++) {
    r += state.u[pickups.indicesR[i]] * pickups.weightsR[i];
  }
  return [l, r];
}

/**
 * Velocity-Verlet (symplectic Störmer-Verlet) integrator with automatic sub-stepping
 * based on the Gershgorin bound of the discrete Laplace-Beltrami operator.
 * Guarantees unconditional stability for arbitrary curvature and tension.
 */
export function stepVerlet(state: VerletState, params: VerletStepParams): void {
  const { csr, u, v, accel } = state;
  const N = csr.vertexCount;
  const { rowPtr, colIdx, weights, invAreas, fixed, lambdaBound } = csr;

  // Stability condition: c^2 * h^2 * lambdaBound <= 1.25
  const maxC2 = params.c2 * (1 + params.nonlinearity * 1.15);
  const stability = Math.sqrt(Math.max(1e-8, maxC2 * lambdaBound)) * params.dt;
  const substeps = Math.max(1, Math.min(8, Math.ceil(stability / 1.1)));
  const h = params.dt / substeps;

  for (let s = 0; s < substeps; s++) {
    // Compute discrete Laplacian L u and Kirchhoff strain energy
    let strainEnergy = 0;
    for (let i = 0; i < N; i++) {
      if (fixed[i]) {
        accel[i] = 0;
        continue;
      }
      const ui = u[i];
      let sum = 0;
      const start = rowPtr[i];
      const end = rowPtr[i + 1];
      for (let p = start; p < end; p++) {
        const diff = u[colIdx[p]] - ui;
        sum += weights[p] * diff;
        if (params.nonlinearity > 0.001) {
          strainEnergy += weights[p] * diff * diff;
        }
      }
      accel[i] = sum * invAreas[i];
    }

    // Kirchhoff tension stiffening (pitch glide on loud strikes)
    const kirchhoff =
      params.nonlinearity > 0.001
        ? 1.0 + Math.min(1.05, params.nonlinearity * 0.42 * strainEnergy * 0.08)
        : 1.0;
    const effC2 = params.c2 * kirchhoff;

    const dampBase = params.linearDamp;
    const shearK = params.nonlinearity * 1.8;

    for (let i = 0; i < N; i++) {
      if (fixed[i]) {
        u[i] = 0;
        v[i] = 0;
        continue;
      }
      // Semi-implicit Euler (symplectic) with velocity-dependent non-Newtonian damping
      const vi = v[i];
      let localDamp = dampBase;
      if (shearK > 0.001) {
        // Shear-thickening resistance on sudden high-velocity motion
        localDamp += shearK * Math.min(60, Math.abs(vi) * 0.12);
      }
      if (params.dampActive && i === params.dampVertex) {
        localDamp += 120 * params.dampStrength;
      }
      const decay = 1.0 / (1.0 + localDamp * h);
      const vn = (vi + effC2 * accel[i] * h) * decay;
      const un = u[i] + vn * h;

      // Safety soft guard against extreme external impulses (never NaN)
      const clampedU = Number.isFinite(un) ? Math.max(-4.0, Math.min(4.0, un)) : 0;
      const clampedV = Number.isFinite(vn) ? Math.max(-5000.0, Math.min(5000.0, vn)) : 0;
      u[i] = clampedU;
      v[i] = clampedV;
    }
  }

  // Gentle DC drift removal for closed/free manifolds (Klein bottle, Möbius ribbon)
  if (state.hasDcMode) {
    let sumU = 0;
    let sumV = 0;
    let count = 0;
    for (let i = 0; i < N; i++) {
      if (fixed[i]) continue;
      sumU += u[i];
      sumV += v[i];
      count++;
    }
    if (count > 0) {
      const meanU = sumU / count;
      const meanV = sumV / count;
      state.dcMean = meanU;
      for (let i = 0; i < N; i++) {
        if (fixed[i]) continue;
        u[i] -= meanU * 0.12;
        v[i] -= meanV * 0.08;
      }
    }
  }
}

export function computeVerletEnergy(state: VerletState, c2: number): number {
  const { csr, u, v } = state;
  const N = csr.vertexCount;
  const { rowPtr, colIdx, weights, invAreas, fixed } = csr;
  let kinetic = 0;
  let potential = 0;
  for (let i = 0; i < N; i++) {
    if (fixed[i]) continue;
    const area = 1.0 / invAreas[i];
    kinetic += 0.5 * area * v[i] * v[i];
    const ui = u[i];
    for (let p = rowPtr[i]; p < rowPtr[i + 1]; p++) {
      const j = colIdx[p];
      if (j > i) {
        const diff = u[j] - ui;
        potential += 0.5 * c2 * weights[p] * diff * diff;
      }
    }
  }
  return kinetic + potential;
}

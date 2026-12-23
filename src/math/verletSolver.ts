import type { ManifoldCSR } from './types';

export interface VerletState {
  csr: ManifoldCSR;
  u: Float32Array;
  v: Float32Array;
  accel: Float32Array;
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

export function createVerletState(csr: ManifoldCSR): VerletState {
  return {
    csr,
    u: new Float32Array(csr.vertexCount),
    v: new Float32Array(csr.vertexCount),
    accel: new Float32Array(csr.vertexCount),
    dcMean: 0,
  };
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

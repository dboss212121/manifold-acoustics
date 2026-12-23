import { describe, expect, it } from 'vitest';
import { solveEigenmodes } from '../src/math/eigensolver';
import {
  buildCSR,
  buildHyperbolicDrum,
  buildKleinBottle,
  buildManifold,
  buildMobiusRibbon,
} from '../src/math/manifolds';
import type { ManifoldId } from '../src/math/types';
import {
  applyVerletStrike,
  buildStereoPickups,
  computeVerletEnergy,
  createVerletState,
  sampleStereoPickups,
  stepVerlet,
} from '../src/math/verletSolver';

describe('Analytical Euclidean Bessel Verification (K = 0)', () => {
  it('matches circular drumhead Bessel zero ratios closely', () => {
    const drum = buildHyperbolicDrum(0.0, 0.0);
    const spec = solveEigenmodes(drum, 16);

    expect(spec.dcModeCount).toBe(0);
    expect(spec.modes[0].ratio).toBeCloseTo(1.0, 4);

    // (1,1) degenerate pair ~ 1.5933
    const f11a = spec.modes[1].ratio;
    const f11b = spec.modes[2].ratio;
    expect(Math.abs(f11a - 1.5933) / 1.5933).toBeLessThan(0.03);
    expect(Math.abs(f11a - f11b) / f11a).toBeLessThan(0.005);

    // (2,1) degenerate pair ~ 2.1355
    const f21 = spec.modes[3].ratio;
    expect(Math.abs(f21 - 2.1355) / 2.1355).toBeLessThan(0.04);

    // (0,2) radial mode ~ 2.2954
    const f02 = spec.modes[5].ratio;
    expect(Math.abs(f02 - 2.2954) / 2.2954).toBeLessThan(0.04);
  });

  it('solves within interactive latency budget (<250ms)', () => {
    const drum = buildHyperbolicDrum(-3.2, 0.0);
    const spec = solveEigenmodes(drum, 32);
    expect(spec.solveMs).toBeLessThan(250);
    expect(spec.modes.length).toBeGreaterThanOrEqual(24);
  });
});

describe('Non-Euclidean Curvature Shift', () => {
  it('produces distinct overtone ratios for hyperbolic, flat, and spherical drums', () => {
    const flat = solveEigenmodes(buildHyperbolicDrum(0.0, 0.0), 12);
    const hyp = solveEigenmodes(buildHyperbolicDrum(-3.0, 0.0), 12);
    const sph = solveEigenmodes(buildHyperbolicDrum(1.3, 0.0), 12);

    const flatR1 = flat.modes[1].ratio;
    const hypR1 = hyp.modes[1].ratio;
    const sphR1 = sph.modes[1].ratio;

    expect(Math.abs(hypR1 - flatR1)).toBeGreaterThan(0.03);
    expect(Math.abs(sphR1 - flatR1)).toBeGreaterThan(0.015);
    expect(Math.sign(hypR1 - flatR1)).not.toBe(Math.sign(sphR1 - flatR1));
  });
});

describe('Topology, Symmetry, and Positivity (All 4 Manifolds)', () => {
  const ids: ManifoldId[] = [
    'hyperbolic-drum',
    'klein-bottle',
    'mobius-ribbon',
    'non-newtonian-strings',
  ];

  for (const id of ids) {
    it(`${id} has strictly positive weights, areas, and PSD Laplacian`, () => {
      const mesh = buildManifold(id, -1.2, 0.05);
      expect(mesh.edges.length).toBeGreaterThan(0);
      for (const e of mesh.edges) {
        expect(e.weight).toBeGreaterThan(0);
        expect(Number.isFinite(e.weight)).toBe(true);
      }
      for (let i = 0; i < mesh.vertexCount; i++) {
        expect(mesh.areas[i]).toBeGreaterThan(0);
        expect(Number.isFinite(mesh.areas[i])).toBe(true);
      }
      const spec = solveEigenmodes(mesh, 16);
      expect(spec.modes.length).toBeGreaterThan(8);
      for (const m of spec.modes) {
        expect(m.eigenvalue).toBeGreaterThan(-1e-7);
        expect(Number.isFinite(m.ratio)).toBe(true);
      }
    });
  }

  it('Klein bottle has exactly 1 DC zero eigenvalue and orientation-reversing gluing', () => {
    const klein = buildKleinBottle(-0.8, 0.0);
    const spec = solveEigenmodes(klein, 10);
    expect(spec.dcModeCount).toBe(1);

    // Check orientation-reversing seam: (i=2, j=11) connects to ((16-2)%16=14, j=0)
    const Nu = 16;
    const Nv = 12;
    const a = 2 * Nv + (Nv - 1);
    const b = ((Nu - 2) % Nu) * Nv + 0;
    const hasGluedEdge = klein.edges.some((e) => (e.a === a && e.b === b) || (e.a === b && e.b === a));
    expect(hasGluedEdge).toBe(true);
  });

  it('Möbius ribbon has half-twist gluing connecting (0, j) to (Nu-1, Nv-1-j)', () => {
    const mobius = buildMobiusRibbon(-1.5, 0.0);
    const spec = solveEigenmodes(mobius, 10);
    expect(spec.dcModeCount).toBe(1);

    const Nu = 28;
    const Nv = 7;
    for (let j = 0; j < Nv; j++) {
      const a = 0 * Nv + j;
      const b = (Nu - 1) * Nv + (Nv - 1 - j);
      const hasTwistEdge = mobius.edges.some((e) => (e.a === a && e.b === b) || (e.a === b && e.b === a));
      expect(hasTwistEdge).toBe(true);
    }
  });
});

describe('Symplectic Verlet Solver Stability & Energy Decay', () => {
  const ids: ManifoldId[] = [
    'hyperbolic-drum',
    'klein-bottle',
    'mobius-ribbon',
    'non-newtonian-strings',
  ];

  for (const id of ids) {
    it(`${id} stays finite and decays over 1 second (48,000 samples) under nonlinear strike`, () => {
      const mesh = buildManifold(id, id === 'hyperbolic-drum' ? -3.2 : -0.8, 0.1);
      const spec = solveEigenmodes(mesh, 8);
      const csr = buildCSR(mesh);
      const state = createVerletState(csr);

      const basePitchHz = 110;
      const omega1 = 2 * Math.PI * basePitchHz;
      const c2 = (omega1 * omega1) / spec.fundamentalEigenvalue;
      const dt = 1 / 48000;

      // Apply strong initial strike on a free vertex
      const strikeIdx = mesh.fixed.findIndex((f) => f === 0);
      expect(strikeIdx).toBeGreaterThanOrEqual(0);
      state.v[strikeIdx] = 420;
      if (strikeIdx + 1 < mesh.vertexCount && !mesh.fixed[strikeIdx + 1]) {
        state.v[strikeIdx + 1] = 280;
      }

      const initialEnergy = computeVerletEnergy(state, c2);
      expect(initialEnergy).toBeGreaterThan(0);

      const stepParams = {
        c2,
        dt,
        linearDamp: 2.2,
        nonlinearity: 0.72,
        dampActive: false,
        dampVertex: 0,
        dampStrength: 0,
      };

      for (let i = 0; i < 48000; i++) {
        stepVerlet(state, stepParams);
      }

      let maxU = 0;
      for (let i = 0; i < state.u.length; i++) {
        expect(Number.isFinite(state.u[i])).toBe(true);
        expect(Number.isFinite(state.v[i])).toBe(true);
        if (Math.abs(state.u[i]) > maxU) maxU = Math.abs(state.u[i]);
      }
      expect(maxU).toBeLessThan(4.0);

      const finalEnergy = computeVerletEnergy(state, c2);
      expect(finalEnergy).toBeLessThan(initialEnergy * 0.25);
    });
  }
});

describe('Acoustic Pickup & Zero-DC-Pinning Verification', () => {
  for (const id of ['klein-bottle', 'mobius-ribbon'] as const) {
    it(`${id} oscillates freely without DC pinning under Gaussian strike`, () => {
      const mesh = buildManifold(id, id === 'klein-bottle' ? -1.1 : -1.8, 0.0);
      const spec = solveEigenmodes(mesh, 12);
      const csr = buildCSR(mesh);
      const pickups = buildStereoPickups(mesh);
      const state = createVerletState(csr, mesh.hasDcMode);

      const omega1 = 2 * Math.PI * 147;
      const c2 = (omega1 * omega1) / spec.fundamentalEigenvalue;
      const dt = 1 / 48000;

      applyVerletStrike(state, mesh, Math.floor(mesh.vertexCount * 0.25), 0.9, 0.65);

      let peak = 0;
      let rmsSq = 0;
      const steps = 12000;
      for (let i = 0; i < steps; i++) {
        stepVerlet(state, {
          c2,
          dt,
          linearDamp: 1.8,
          nonlinearity: 0.18,
          dampActive: false,
          dampVertex: 0,
          dampStrength: 0,
        });
        const [l, r] = sampleStereoPickups(state, pickups);
        const m = Math.max(Math.abs(l), Math.abs(r));
        if (m > peak) peak = m;
        rmsSq += 0.5 * (l * l + r * r);
      }

      const rms = Math.sqrt(rmsSq / steps);
      let meanU = 0;
      for (let i = 0; i < state.u.length; i++) meanU += state.u[i];
      meanU /= state.u.length;

      expect(Math.abs(meanU)).toBeLessThan(0.05);
      expect(peak).toBeLessThan(3.0);
      expect(rms).toBeGreaterThan(0.015);
    });
  }

  it('all 6 strings on non-newtonian-strings produce audible stereo pickup RMS', () => {
    const mesh = buildManifold('non-newtonian-strings', -0.6, 0.14);
    const spec = solveEigenmodes(mesh, 12);
    const csr = buildCSR(mesh);
    const pickups = buildStereoPickups(mesh);
    const omega1 = 2 * Math.PI * 130.8;
    const c2 = (omega1 * omega1) / spec.fundamentalEigenvalue;
    const dt = 1 / 48000;

    expect(mesh.stringGroups?.length).toBe(6);

    for (let s = 0; s < 6; s++) {
      const grp = mesh.stringGroups![s];
      const pluckIdx = grp[Math.floor(grp.length * 0.45)];
      const state = createVerletState(csr, mesh.hasDcMode);
      applyVerletStrike(state, mesh, pluckIdx, 0.9, 0.62);

      let rmsSq = 0;
      const steps = 8000;
      for (let i = 0; i < steps; i++) {
        stepVerlet(state, {
          c2,
          dt,
          linearDamp: 1.6,
          nonlinearity: 0.25,
          dampActive: false,
          dampVertex: 0,
          dampStrength: 0,
        });
        const [l, r] = sampleStereoPickups(state, pickups);
        rmsSq += 0.5 * (l * l + r * r);
      }

      const rms = Math.sqrt(rmsSq / steps);
      expect(rms).toBeGreaterThan(0.015);
    }
  });
});


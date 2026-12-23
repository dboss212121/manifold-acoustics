import type { EigenMode, EigenSpectrum, ManifoldMesh } from './types';

/**
 * Exact Householder tridiagonalization of a symmetric n x n matrix A (stored row-major Float64Array).
 * On return:
 *   d[0..n-1] holds diagonal elements
 *   e[0..n-1] holds off-diagonal elements (e[0] = 0, e[i] = T[i, i-1])
 *   z holds the orthogonal transformation matrix Q such that Q^T A Q = T
 */
function tridiagonalize(
  n: number,
  a: Float64Array,
  d: Float64Array,
  e: Float64Array
): Float64Array {
  const z = new Float64Array(a);

  for (let i = n - 1; i > 0; i--) {
    const l = i - 1;
    let h = 0.0;
    let scale = 0.0;

    if (l > 0) {
      for (let k = 0; k <= l; k++) {
        scale += Math.abs(z[i * n + k]);
      }
      if (scale === 0.0) {
        e[i] = z[i * n + l];
      } else {
        for (let k = 0; k <= l; k++) {
          const val = z[i * n + k] / scale;
          z[i * n + k] = val;
          h += val * val;
        }
        let f = z[i * n + l];
        let g = f >= 0.0 ? -Math.sqrt(h) : Math.sqrt(h);
        e[i] = scale * g;
        h -= f * g;
        z[i * n + l] = f - g;
        f = 0.0;

        for (let j = 0; j <= l; j++) {
          z[j * n + i] = z[i * n + j] / h;
          g = 0.0;
          for (let k = 0; k <= j; k++) {
            g += z[j * n + k] * z[i * n + k];
          }
          for (let k = j + 1; k <= l; k++) {
            g += z[k * n + j] * z[i * n + k];
          }
          e[j] = g / h;
          f += e[j] * z[i * n + j];
        }

        const hh = f / (h + h);
        for (let j = 0; j <= l; j++) {
          f = z[i * n + j];
          e[j] = g = e[j] - hh * f;
          for (let k = 0; k <= j; k++) {
            z[j * n + k] -= f * e[k] + g * z[i * n + k];
          }
        }
      }
    } else {
      e[i] = z[i * n + l];
    }
    d[i] = h;
  }

  d[0] = 0.0;
  e[0] = 0.0;

  // Accumulate orthogonal matrix Q
  for (let i = 0; i < n; i++) {
    const l = i - 1;
    if (d[i] !== 0.0) {
      for (let j = 0; j <= l; j++) {
        let g = 0.0;
        for (let k = 0; k <= l; k++) {
          g += z[i * n + k] * z[k * n + j];
        }
        for (let k = 0; k <= l; k++) {
          z[k * n + j] -= g * z[k * n + i];
        }
      }
    }
    d[i] = z[i * n + i];
    z[i * n + i] = 1.0;
    for (let j = 0; j <= l; j++) {
      z[j * n + i] = 0.0;
      z[i * n + j] = 0.0;
    }
  }

  return z;
}

function pythag(a: number, b: number): number {
  const absa = Math.abs(a);
  const absb = Math.abs(b);
  if (absa > absb) {
    const r = absb / absa;
    return absa * Math.sqrt(1.0 + r * r);
  }
  if (absb === 0.0) return 0.0;
  const r = absa / absb;
  return absb * Math.sqrt(1.0 + r * r);
}

/**
 * Implicit QL algorithm with Wilkinson shifts for a symmetric tridiagonal matrix.
 * Standard Numerical Recipes tqli adapted to 0-based indexing.
 * Columns of z become the orthonormal eigenvectors corresponding to d.
 */
function tqli(n: number, d: Float64Array, e: Float64Array, z: Float64Array): void {
  for (let i = 1; i < n; i++) e[i - 1] = e[i];
  e[n - 1] = 0.0;

  for (let l = 0; l < n; l++) {
    let iter = 0;
    let m = l;
    do {
      for (m = l; m < n - 1; m++) {
        const dd = Math.abs(d[m]) + Math.abs(d[m + 1]);
        if (Math.abs(e[m]) + dd === dd) break;
      }
      if (m !== l) {
        if (iter++ >= 60) {
          throw new Error(`tqli did not converge at mode ${l}`);
        }
        let g = (d[l + 1] - d[l]) / (2.0 * e[l]);
        let r = pythag(g, 1.0);
        g = d[m] - d[l] + e[l] / (g + (g >= 0.0 ? Math.abs(r) : -Math.abs(r)));
        let s = 1.0;
        let c = 1.0;
        let p = 0.0;
        let i = m - 1;
        for (; i >= l; i--) {
          let f = s * e[i];
          const b = c * e[i];
          r = pythag(f, g);
          e[i + 1] = r;
          if (r === 0.0) {
            d[i + 1] -= p;
            e[m] = 0.0;
            break;
          }
          s = f / r;
          c = g / r;
          g = d[i + 1] - p;
          r = (d[i] - g) * s + 2.0 * c * b;
          p = s * r;
          d[i + 1] = g + p;
          g = c * r - b;
          for (let k = 0; k < n; k++) {
            const kn = k * n;
            f = z[kn + i + 1];
            z[kn + i + 1] = s * z[kn + i] + c * f;
            z[kn + i] = c * z[kn + i] - s * f;
          }
        }
        if (r === 0.0 && i >= l) continue;
        d[l] -= p;
        e[l] = g;
        e[m] = 0.0;
      }
    } while (m !== l);
  }
}

/**
 * Computes exact acoustic eigenmodes of the discrete Laplace-Beltrami operator:
 *   H = M^{-1/2} L M^{-1/2}
 * restricted to free (non-Dirichlet) vertices.
 */
export function solveEigenmodes(mesh: ManifoldMesh, maxModes = 32): EigenSpectrum {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const N = mesh.vertexCount;

  // Map free vertices to compact indices 0..m-1
  const freeToGlobal: number[] = [];
  const globalToFree = new Int32Array(N).fill(-1);
  for (let i = 0; i < N; i++) {
    if (!mesh.fixed[i]) {
      globalToFree[i] = freeToGlobal.length;
      freeToGlobal.push(i);
    }
  }
  const m = freeToGlobal.length;
  const invSqrtA = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    invSqrtA[i] = 1.0 / Math.sqrt(Math.max(1e-8, mesh.areas[i]));
  }

  // Assemble symmetric normalized Laplacian H
  const H = new Float64Array(m * m);
  for (let e = 0; e < mesh.edges.length; e++) {
    const { a, b, weight } = mesh.edges[e];
    const fa = globalToFree[a];
    const fb = globalToFree[b];
    if (fa >= 0) {
      H[fa * m + fa] += weight * invSqrtA[a] * invSqrtA[a];
    }
    if (fb >= 0) {
      H[fb * m + fb] += weight * invSqrtA[b] * invSqrtA[b];
    }
    if (fa >= 0 && fb >= 0) {
      const off = -weight * invSqrtA[a] * invSqrtA[b];
      H[fa * m + fb] += off;
      H[fb * m + fa] += off;
    }
  }

  const d = new Float64Array(m);
  const e = new Float64Array(m);
  const z = tridiagonalize(m, H, d, e);
  tqli(m, d, e, z);

  // Sort eigenvalues ascending
  const order = Array.from({ length: m }, (_, i) => i);
  order.sort((a, b) => d[a] - d[b]);

  const dcTol = 1e-7;
  let dcModeCount = 0;
  let fundamentalEigenvalue = 0;
  const modes: EigenMode[] = [];

  for (let r = 0; r < m; r++) {
    const col = order[r];
    const eig = Math.max(0, d[col]);
    if (eig < dcTol) {
      dcModeCount++;
      continue;
    }
    if (fundamentalEigenvalue === 0) {
      fundamentalEigenvalue = eig;
    }
    if (modes.length >= maxModes) continue;

    // Reconstruct physical mode shape phi = M^{-1/2} v, normalized to max |phi| = 1
    const shape = new Float32Array(N);
    let maxAbs = 0;
    for (let j = 0; j < m; j++) {
      const gi = freeToGlobal[j];
      const val = z[j * m + col] * invSqrtA[gi];
      shape[gi] = val;
      const abs = Math.abs(val);
      if (abs > maxAbs) maxAbs = abs;
    }
    let sumSq = 0;
    if (maxAbs > 1e-12) {
      const invMax = 1 / maxAbs;
      for (let i = 0; i < N; i++) {
        shape[i] *= invMax;
        sumSq += shape[i] * shape[i];
      }
    }
    modes.push({
      index: modes.length,
      eigenvalue: eig,
      ratio: Math.sqrt(eig / fundamentalEigenvalue),
      shape,
      rmsAmplitude: Math.sqrt(sumSq / N),
    });
  }

  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return {
    fundamentalEigenvalue: fundamentalEigenvalue || 1,
    dcModeCount,
    modes,
    solveMs: t1 - t0,
  };
}

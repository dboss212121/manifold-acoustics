import type { Edge, Face, ManifoldCSR, ManifoldId, ManifoldMesh, ReferenceRatio } from './types';

export const BESSEL_RATIOS: ReferenceRatio[] = [
  { ratio: 1.0, label: '(0,1)' },
  { ratio: 1.5933, label: '(1,1)' },
  { ratio: 2.1355, label: '(2,1)' },
  { ratio: 2.2954, label: '(0,2)' },
  { ratio: 2.653, label: '(3,1)' },
  { ratio: 2.9173, label: '(1,2)' },
  { ratio: 3.1554, label: '(4,1)' },
];

export const HARMONIC_RATIOS: ReferenceRatio[] = [
  { ratio: 1.0, label: '1f' },
  { ratio: 2.0, label: '2f' },
  { ratio: 3.0, label: '3f' },
  { ratio: 4.0, label: '4f' },
  { ratio: 5.0, label: '5f' },
];

function clamp(x: number, min: number, max: number): number {
  return x < min ? min : x > max ? max : x;
}

function addUniqueEdge(edgeMap: Map<number, Edge>, a: number, b: number, weight: number, n: number): void {
  if (a === b) return;
  const i = a < b ? a : b;
  const j = a < b ? b : a;
  const key = i * n + j;
  const existing = edgeMap.get(key);
  if (existing) {
    existing.weight += weight;
  } else {
    edgeMap.set(key, { a: i, b: j, weight });
  }
}

/**
 * Constant-curvature circumference function S_K(rho):
 * - K = 0: rho (Euclidean)
 * - K < 0: sinh(sqrt(-K)*rho) / sqrt(-K) (Hyperbolic)
 * - K > 0: sin(sqrt(K)*rho) / sqrt(K) (Spherical)
 */
function metricS(rho: number, K: number): number {
  if (Math.abs(K) < 1e-5) return rho;
  if (K < 0) {
    const k = Math.sqrt(-K);
    return Math.sinh(k * rho) / k;
  }
  const k = Math.sqrt(Math.min(K, 2.2));
  return Math.sin(k * rho) / k;
}

function computeVertexNormals(
  vertexCount: number,
  positions: Float32Array,
  faces: Face[],
  invertFallback = false
): Float32Array {
  const normals = new Float32Array(vertexCount * 3);
  for (let f = 0; f < faces.length; f++) {
    const idx = faces[f].indices;
    if (idx.length < 3) continue;
    const i0 = idx[0] * 3;
    const i1 = idx[1] * 3;
    const i2 = idx[2] * 3;
    const ax = positions[i1] - positions[i0];
    const ay = positions[i1 + 1] - positions[i0 + 1];
    const az = positions[i1 + 2] - positions[i0 + 2];
    const bx = positions[i2] - positions[i0];
    const by = positions[i2 + 1] - positions[i0 + 1];
    const bz = positions[i2 + 2] - positions[i0 + 2];
    const nx = ay * bz - az * by;
    const ny = az * bx - ax * bz;
    const nz = ax * by - ay * bx;
    for (let k = 0; k < idx.length; k++) {
      const vi = idx[k] * 3;
      normals[vi] += nx;
      normals[vi + 1] += ny;
      normals[vi + 2] += nz;
    }
  }
  for (let i = 0; i < vertexCount; i++) {
    const vi = i * 3;
    const nx = normals[vi];
    const ny = normals[vi + 1];
    const nz = normals[vi + 2];
    const len = Math.hypot(nx, ny, nz);
    if (len > 1e-8) {
      normals[vi] = nx / len;
      normals[vi + 1] = ny / len;
      normals[vi + 2] = nz / len;
    } else {
      normals[vi] = 0;
      normals[vi + 1] = invertFallback ? -1 : 1;
      normals[vi + 2] = 0;
    }
  }
  return normals;
}

/**
 * Normalize positions so the mesh fits nicely inside a sphere of radius ~targetRadius.
 */
function normalizePositions(positions: Float32Array, vertexCount: number, targetRadius = 1.0): void {
  let cx = 0;
  let cy = 0;
  let cz = 0;
  for (let i = 0; i < vertexCount; i++) {
    cx += positions[i * 3];
    cy += positions[i * 3 + 1];
    cz += positions[i * 3 + 2];
  }
  cx /= vertexCount;
  cy /= vertexCount;
  cz /= vertexCount;
  let maxR = 1e-6;
  for (let i = 0; i < vertexCount; i++) {
    const x = positions[i * 3] - cx;
    const y = positions[i * 3 + 1] - cy;
    const z = positions[i * 3 + 2] - cz;
    positions[i * 3] = x;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = z;
    const r = Math.hypot(x, y, z);
    if (r > maxR) maxR = r;
  }
  const scale = targetRadius / maxR;
  for (let i = 0; i < vertexCount * 3; i++) {
    positions[i] *= scale;
  }
}

export function buildHyperbolicDrum(curvature: number, warp = 0): ManifoldMesh {
  const K = clamp(curvature, -5.0, 2.2);
  const wParam = clamp(warp, -0.5, 0.5);
  const R = 8; // concentric rings
  const M = 20; // angular sectors
  const N = 1 + R * M; // 161 vertices

  const dr = 1 / R;
  const dtheta = (2 * Math.PI) / M;

  const positions = new Float32Array(N * 3);
  const flatPositions = new Float32Array(N * 3);
  const uvs = new Float32Array(N * 2);
  const areas = new Float32Array(N);
  const fixed = new Uint8Array(N);
  const edgeMap = new Map<number, Edge>();
  const faces: Face[] = [];

  const idxOf = (k: number, m: number): number => {
    if (k === 0) return 0;
    return 1 + (k - 1) * M + ((m % M) + M) % M;
  };

  // Anisotropic radial/circumferential conductance ratio modulated by warp
  const radialScale = Math.exp(wParam * 0.55);
  const angularScale = Math.exp(-wParam * 0.55);

  // Center vertex (0)
  positions[0] = 0;
  positions[1] = 0;
  positions[2] = 0;
  flatPositions[0] = 0;
  flatPositions[1] = 0;
  flatPositions[2] = 0;
  uvs[0] = 0.5;
  uvs[1] = 0.5;
  const sHalf = metricS(dr * 0.5, K);
  areas[0] = Math.PI * (dr * 0.5) * (dr * 0.5) * (sHalf / (dr * 0.5));

  // Center to ring 1 weights
  const wCenter = ((sHalf * dtheta) / dr) * radialScale;
  for (let m = 0; m < M; m++) {
    addUniqueEdge(edgeMap, 0, idxOf(1, m), wCenter, N);
  }

  // Ring vertices
  for (let k = 1; k <= R; k++) {
    const r = k * dr;
    const isOuter = k === R;
    const sR = metricS(r, K);
    const sRPlus = metricS((k + 0.5) * dr, K);

    // Visual radius in flat/intrinsic projection (Poincaré-like spacing)
    let rFlat = r;
    if (K < -1e-5) {
      const sk = Math.sqrt(-K);
      rFlat = Math.tanh(0.45 * sk * r) / Math.tanh(0.45 * sk);
    } else if (K > 1e-5) {
      const sk = Math.sqrt(K);
      rFlat = Math.sin(0.65 * sk * r) / Math.sin(0.65 * sk);
    }

    for (let m = 0; m < M; m++) {
      const theta = m * dtheta;
      const v = idxOf(k, m);
      if (isOuter) fixed[v] = 1;

      areas[v] = Math.max(1e-6, sR * dr * dtheta);

      // Flat intrinsic projection (XZ plane)
      const fx = rFlat * Math.cos(theta);
      const fz = rFlat * Math.sin(theta);
      flatPositions[v * 3] = fx;
      flatPositions[v * 3 + 1] = 0;
      flatPositions[v * 3 + 2] = fz;

      uvs[v * 2] = 0.5 + 0.5 * r * Math.cos(theta);
      uvs[v * 2 + 1] = 0.5 + 0.5 * r * Math.sin(theta);

      // 3D immersion reflecting Gaussian curvature sign
      let x = r * Math.cos(theta);
      let y = 0;
      let z = r * Math.sin(theta);
      if (K < -1e-5) {
        const sk = Math.sqrt(-K);
        const flare = 1 + 0.08 * sk * r * r;
        const ruffleCount = wParam < -0.15 ? 4 : wParam > 0.15 ? 2 : 3;
        x *= flare;
        z *= flare;
        y = 0.22 * sk * r * r * Math.cos(ruffleCount * theta);
      } else if (K > 1e-5) {
        const sk = Math.sqrt(K);
        const angle = sk * r * 0.72;
        const rad = Math.sin(angle) / Math.max(0.01, Math.sin(sk * 0.72));
        x = rad * Math.cos(theta);
        z = rad * Math.sin(theta);
        y = (Math.cos(angle) - Math.cos(sk * 0.72)) / Math.max(0.25, sk * 0.92) - 0.15;
      } else if (Math.abs(wParam) > 1e-4) {
        // Subtle warp ovalizing in Euclidean case
        x *= 1 + 0.22 * wParam;
        z *= 1 - 0.22 * wParam;
      }

      positions[v * 3] = x;
      positions[v * 3 + 1] = y;
      positions[v * 3 + 2] = z;

      // Radial edge to next ring
      if (k < R) {
        const wr = ((sRPlus * dtheta) / dr) * radialScale;
        addUniqueEdge(edgeMap, v, idxOf(k + 1, m), wr, N);
      }

      // Circumferential edge
      const wt = (dr / (sR * dtheta)) * angularScale;
      addUniqueEdge(edgeMap, v, idxOf(k, m + 1), wt, N);

      // Faces for rendering
      if (k === 1) {
        faces.push({ indices: [0, idxOf(1, m + 1), idxOf(1, m)] });
      } else {
        faces.push({
          indices: [idxOf(k - 1, m), idxOf(k - 1, m + 1), idxOf(k, m + 1), idxOf(k, m)],
        });
      }
    }
  }

  normalizePositions(positions, N, 1.0);
  const normals = computeVertexNormals(N, positions, faces, false);
  // Flip normals if center points downward so positive wave displacement points upward
  if (normals[1] < 0) {
    for (let i = 0; i < normals.length; i++) normals[i] = -normals[i];
  }

  const pickups: [number, number] = [idxOf(4, 3), idxOf(5, 13)];

  return {
    id: 'hyperbolic-drum',
    name: 'Hyperbolic Drum',
    vertexCount: N,
    positions,
    normals,
    flatPositions,
    uvs,
    areas,
    fixed,
    edges: Array.from(edgeMap.values()),
    faces,
    pickups,
    curvature: K,
    warp: wParam,
    referenceRatios: BESSEL_RATIOS,
    hasDcMode: false,
  };
}

export function buildKleinBottle(curvature: number, warp = 0): ManifoldMesh {
  const K = clamp(curvature, -5.0, 2.2);
  const wParam = clamp(warp, -0.5, 0.5);
  const Nu = 16;
  const Nv = 12;
  const N = Nu * Nv; // 192 vertices, closed non-orientable manifold

  const positions = new Float32Array(N * 3);
  const flatPositions = new Float32Array(N * 3);
  const uvs = new Float32Array(N * 2);
  const areas = new Float32Array(N);
  const fixed = new Uint8Array(N); // all free (0)
  const edgeMap = new Map<number, Edge>();
  const faces: Face[] = [];

  const idxOf = (i: number, j: number): number => {
    let ii = i % Nu;
    if (ii < 0) ii += Nu;
    let jj = j;
    // Orientation-reversing gluing along v boundary: (i, Nv) -> ((Nu - i) % Nu, 0)
    while (jj >= Nv) {
      jj -= Nv;
      ii = (Nu - ii) % Nu;
    }
    while (jj < 0) {
      jj += Nv;
      ii = (Nu - ii) % Nu;
    }
    return ii * Nv + jj;
  };

  const du = (2 * Math.PI) / Nu;
  const dv = (2 * Math.PI) / Nv;
  const neckMod = 0.38 * clamp(K / 3.0, -0.75, 0.7);
  const aspect = Math.exp(wParam * 0.65);

  const gUAt = (vRad: number): number => Math.max(0.35, 1 + neckMod * Math.cos(vRad));
  const Rmaj = 2.05;

  for (let i = 0; i < Nu; i++) {
    const u = (i / Nu) * 2 * Math.PI;
    const cu = Math.cos(u);
    const su = Math.sin(u);
    const cu2 = Math.cos(u * 0.5);
    const su2 = Math.sin(u * 0.5);

    for (let j = 0; j < Nv; j++) {
      const v = (j / Nv) * 2 * Math.PI;
      const cv = Math.cos(v);
      const sv = Math.sin(v);
      const idx = idxOf(i, j);

      // Metric dual area modulated by neck constriction & aspect warp
      const gu = gUAt(v) * aspect;
      const gv = 1 / aspect;
      areas[idx] = Math.max(1e-5, gu * gv * du * dv);

      // Flat intrinsic fundamental domain (XZ plane)
      flatPositions[idx * 3] = ((i / Nu) - 0.5) * 1.9;
      flatPositions[idx * 3 + 1] = 0;
      flatPositions[idx * 3 + 2] = ((j / Nv) - 0.5) * 1.5;

      uvs[idx * 2] = i / Nu;
      uvs[idx * 2 + 1] = j / Nv;

      // Figure-8 Klein bottle immersion
      const tubeScale = 0.92 + neckMod * 0.55 * cv;
      const rad = Rmaj + tubeScale * (cu2 * sv - su2 * Math.sin(2 * v) * 0.5);
      const x = rad * cu;
      const z = rad * su;
      const y = tubeScale * (su2 * sv + cu2 * Math.sin(2 * v) * 0.5) * 1.15;

      positions[idx * 3] = x;
      positions[idx * 3 + 1] = y;
      positions[idx * 3 + 2] = z;

      // Edge along u
      const wu = (gv * dv) / (gu * du);
      addUniqueEdge(edgeMap, idx, idxOf(i + 1, j), wu, N);

      // Edge along v (uses orientation-reversing gluing across j = Nv - 1 -> 0)
      const vMid = ((j + 0.5) / Nv) * 2 * Math.PI;
      const guMid = gUAt(vMid) * aspect;
      const wv = (guMid * du) / (gv * dv);
      addUniqueEdge(edgeMap, idx, idxOf(i, j + 1), wv, N);

      // Render face
      faces.push({
        indices: [idxOf(i, j), idxOf(i + 1, j), idxOf(i + 1, j + 1), idxOf(i, j + 1)],
      });
    }
  }

  normalizePositions(positions, N, 0.80);
  const normals = computeVertexNormals(N, positions, faces, false);

  return {
    id: 'klein-bottle',
    name: 'Klein Bottle',
    vertexCount: N,
    positions,
    normals,
    flatPositions,
    uvs,
    areas,
    fixed,
    edges: Array.from(edgeMap.values()),
    faces,
    pickups: [idxOf(2, 3), idxOf(10, 9)],
    curvature: K,
    warp: wParam,
    referenceRatios: [
      { ratio: 1.0, label: 'm₁' },
      { ratio: 1.414, label: '√2' },
      { ratio: 2.0, label: '2f' },
      { ratio: 2.236, label: '√5' },
    ],
    hasDcMode: true,
  };
}

export function buildMobiusRibbon(curvature: number, warp = 0): ManifoldMesh {
  const K = clamp(curvature, -5.0, 2.2);
  const wParam = clamp(warp, -0.5, 0.5);
  const Nu = 28;
  const Nv = 7;
  const N = Nu * Nv; // 196 vertices

  const positions = new Float32Array(N * 3);
  const flatPositions = new Float32Array(N * 3);
  const uvs = new Float32Array(N * 2);
  const areas = new Float32Array(N);
  const fixed = new Uint8Array(N); // free Neumann edges
  const edgeMap = new Map<number, Edge>();
  const faces: Face[] = [];

  const idxOf = (i: number, j: number): number => {
    let ii = i;
    let jj = j;
    // Non-orientable half-twist gluing: (Nu, j) -> (0, Nv - 1 - j)
    while (ii >= Nu) {
      ii -= Nu;
      jj = Nv - 1 - jj;
    }
    while (ii < 0) {
      ii += Nu;
      jj = Nv - 1 - jj;
    }
    jj = clamp(jj, 0, Nv - 1);
    return ii * Nv + jj;
  };

  const du = (2 * Math.PI) / Nu;
  const widthTotal = 0.85 * Math.exp(wParam * 0.45);
  const dv = widthTotal / (Nv - 1);

  // Metric flare factor: negative curvature flares edges longer (hyperbolic ribbon)
  // positive curvature tightens edges (spherical ribbon)
  const flareStrength = clamp(-K * 0.16, -0.35, 0.72);
  const gUAt = (s: number): number => Math.max(0.32, 1.0 + flareStrength * s * s);
  const R = 1.05;

  for (let i = 0; i < Nu; i++) {
    const u = (i / Nu) * 2 * Math.PI;
    const cu = Math.cos(u);
    const su = Math.sin(u);
    const cu2 = Math.cos(u * 0.5);
    const su2 = Math.sin(u * 0.5);

    for (let j = 0; j < Nv; j++) {
      const s = (j / (Nv - 1)) * 2 - 1; // -1..1 across strip width
      const wOff = s * widthTotal * 0.5;
      const idx = idxOf(i, j);

      const gu = gUAt(s);
      // Edge nodes carry half dual width
      const widthWeight = j === 0 || j === Nv - 1 ? 0.5 : 1.0;
      areas[idx] = Math.max(1e-5, gu * du * dv * widthWeight);

      // Flat intrinsic strip domain
      flatPositions[idx * 3] = ((i / Nu) - 0.5) * 2.1;
      flatPositions[idx * 3 + 1] = 0;
      flatPositions[idx * 3 + 2] = s * 0.58;

      uvs[idx * 2] = i / Nu;
      uvs[idx * 2 + 1] = j / (Nv - 1);

      // Visual 3D Möbius immersion with curvature-responsive edge ripple
      const ripple = K < -0.2 ? 0.09 * Math.sqrt(-K) * s * s * Math.cos(3 * u) : 0;
      const rad = R + wOff * cu2;
      const x = rad * cu;
      const z = rad * su;
      const y = wOff * su2 + ripple;

      positions[idx * 3] = x;
      positions[idx * 3 + 1] = y;
      positions[idx * 3 + 2] = z;

      // Edge along u (wraps with half-twist at i = Nu - 1 -> 0!)
      const edgeWidthWeight = j === 0 || j === Nv - 1 ? 0.5 : 1.0;
      const wu = ((dv * edgeWidthWeight) / (gu * du)) * (1 + 0.35 * wParam * Math.abs(s));
      addUniqueEdge(edgeMap, idx, idxOf(i + 1, j), wu, N);

      // Transverse edge across width
      if (j < Nv - 1) {
        const sMid = ((j + 0.5) / (Nv - 1)) * 2 - 1;
        const guMid = gUAt(sMid);
        const wv = (guMid * du) / dv;
        addUniqueEdge(edgeMap, idx, idxOf(i, j + 1), wv, N);

        faces.push({
          indices: [idxOf(i, j), idxOf(i + 1, j), idxOf(i + 1, j + 1), idxOf(i, j + 1)],
        });
      }
    }
  }

  normalizePositions(positions, N, 1.04);
  const normals = computeVertexNormals(N, positions, faces, false);

  return {
    id: 'mobius-ribbon',
    name: 'Möbius Ribbon',
    vertexCount: N,
    positions,
    normals,
    flatPositions,
    uvs,
    areas,
    fixed,
    edges: Array.from(edgeMap.values()),
    faces,
    pickups: [idxOf(5, 1), idxOf(19, 5)],
    curvature: K,
    warp: wParam,
    referenceRatios: HARMONIC_RATIOS,
    hasDcMode: true,
  };
}

export function buildNonNewtonianStrings(curvature: number, warp = 0): ManifoldMesh {
  const K = clamp(curvature, -5.0, 2.2);
  const wParam = clamp(warp, -0.5, 0.5);
  const numStrings = 6;
  const nodesPerString = 32;
  const N = numStrings * nodesPerString; // 192 vertices

  const positions = new Float32Array(N * 3);
  const flatPositions = new Float32Array(N * 3);
  const uvs = new Float32Array(N * 2);
  const areas = new Float32Array(N);
  const fixed = new Uint8Array(N);
  const edgeMap = new Map<number, Edge>();
  const faces: Face[] = [];
  const stringGroups: number[][] = [];

  // Open lush chord intervals: 1, 5/4, 3/2, 15/8, 2, 5/2
  const baseRatios = [1.0, 1.25, 1.5, 1.875, 2.0, 2.5];
  // Curvature warps the tuning ratio exponent (stretched inharmonic vs compressed dark)
  const stretchExp = 1.0 + clamp(K * 0.08, -0.28, 0.25);
  const bridgeCoupling = Math.max(0.02, 0.12 + wParam * 0.8) * 1.4;

  const idxOf = (s: number, k: number): number => s * nodesPerString + k;
  const dx = 1.0 / (nodesPerString - 1);

  for (let s = 0; s < numStrings; s++) {
    const group: number[] = [];
    const ratio = Math.pow(baseRatios[s], stretchExp);
    // Wave speed^2 ratio along string s
    const tension = ratio * ratio;
    const zPos = ((s / (numStrings - 1)) - 0.5) * 1.32;
    const stringLength = 2.05 / (0.85 + 0.18 * (s / (numStrings - 1)));

    for (let k = 0; k < nodesPerString; k++) {
      const t = k / (nodesPerString - 1);
      const idx = idxOf(s, k);
      group.push(idx);

      if (k === 0 || k === nodesPerString - 1) fixed[idx] = 1;
      areas[idx] = dx;

      const x = (t - 0.5) * stringLength;
      const bowCurve = 0.06 * Math.sin(t * Math.PI) * (s - 2.5) * 0.18;
      positions[idx * 3] = x;
      positions[idx * 3 + 1] = 0.08 + bowCurve;
      positions[idx * 3 + 2] = zPos;

      flatPositions[idx * 3] = (t - 0.5) * 2.1;
      flatPositions[idx * 3 + 1] = 0;
      flatPositions[idx * 3 + 2] = zPos;

      uvs[idx * 2] = t;
      uvs[idx * 2 + 1] = s / (numStrings - 1);

      if (k < nodesPerString - 1) {
        addUniqueEdge(edgeMap, idx, idxOf(s, k + 1), tension / dx, N);
      }

      // Subtle bridge coupling near the left/right ends controlled by warp
      if (s < numStrings - 1 && (k === 2 || k === 3 || k === nodesPerString - 3 || k === nodesPerString - 4)) {
        addUniqueEdge(edgeMap, idx, idxOf(s + 1, k), bridgeCoupling * (k === 2 || k === nodesPerString - 3 ? 1.5 : 0.6), N);
      }
    }

    // Create thin visual ribbon faces between adjacent nodes so depth shading / normal wave works smoothly
    for (let k = 0; k < nodesPerString - 1; k++) {
      const a = idxOf(s, k);
      const b = idxOf(s, k + 1);
      // Slight virtual normal up
      if (s < numStrings - 1 && k % 4 === 0 && false) {
        faces.push({ indices: [a, b, idxOf(s + 1, k + 1), idxOf(s + 1, k)] });
      }
    }
    stringGroups.push(group);
  }

  const normals = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    normals[i * 3] = 0;
    normals[i * 3 + 1] = 1;
    normals[i * 3 + 2] = 0;
  }

  return {
    id: 'non-newtonian-strings',
    name: 'Non-Newtonian Strings',
    vertexCount: N,
    positions,
    normals,
    flatPositions,
    uvs,
    areas,
    fixed,
    edges: Array.from(edgeMap.values()),
    faces,
    stringGroups,
    pickups: [idxOf(1, 7), idxOf(4, 24)],
    curvature: K,
    warp: wParam,
    referenceRatios: HARMONIC_RATIOS,
    hasDcMode: false,
  };
}

export function buildManifold(id: ManifoldId, curvature: number, warp: number): ManifoldMesh {
  switch (id) {
    case 'hyperbolic-drum':
      return buildHyperbolicDrum(curvature, warp);
    case 'klein-bottle':
      return buildKleinBottle(curvature, warp);
    case 'mobius-ribbon':
      return buildMobiusRibbon(curvature, warp);
    case 'non-newtonian-strings':
      return buildNonNewtonianStrings(curvature, warp);
  }
}

export function buildCSR(mesh: ManifoldMesh): ManifoldCSR {
  const N = mesh.vertexCount;
  const degree = new Int32Array(N);
  for (let e = 0; e < mesh.edges.length; e++) {
    const edge = mesh.edges[e];
    degree[edge.a]++;
    degree[edge.b]++;
  }

  const rowPtr = new Int32Array(N + 1);
  for (let i = 0; i < N; i++) {
    rowPtr[i + 1] = rowPtr[i] + degree[i];
  }

  const total = rowPtr[N];
  const colIdx = new Int32Array(total);
  const weights = new Float32Array(total);
  const cursor = new Int32Array(rowPtr);

  for (let e = 0; e < mesh.edges.length; e++) {
    const edge = mesh.edges[e];
    const pa = cursor[edge.a]++;
    colIdx[pa] = edge.b;
    weights[pa] = edge.weight;

    const pb = cursor[edge.b]++;
    colIdx[pb] = edge.a;
    weights[pb] = edge.weight;
  }

  const invAreas = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    invAreas[i] = 1.0 / Math.max(1e-7, mesh.areas[i]);
  }

  // Gershgorin upper bound on eigenvalues of M^{-1} L
  let lambdaBound = 0;
  for (let i = 0; i < N; i++) {
    if (mesh.fixed[i]) continue;
    let rowSum = 0;
    for (let p = rowPtr[i]; p < rowPtr[i + 1]; p++) {
      rowSum += weights[p];
    }
    const diag = rowSum * invAreas[i];
    if (2 * diag > lambdaBound) lambdaBound = 2 * diag;
  }

  return {
    vertexCount: N,
    rowPtr,
    colIdx,
    weights,
    invAreas,
    fixed: mesh.fixed,
    lambdaBound: Math.max(1e-4, lambdaBound),
  };
}

export type ManifoldId =
  | 'hyperbolic-drum'
  | 'klein-bottle'
  | 'mobius-ribbon'
  | 'non-newtonian-strings'
  | 'tesseract'
  | 'wormhole'
  | 'sierpinski';

export interface Edge {
  a: number;
  b: number;
  weight: number;
}

export interface Face {
  indices: number[];
}

export interface ReferenceRatio {
  ratio: number;
  label: string;
}

export interface ManifoldMesh {
  id: ManifoldId;
  name: string;
  vertexCount: number;
  positions: Float32Array;
  normals: Float32Array;
  flatPositions: Float32Array;
  uvs: Float32Array;
  areas: Float32Array;
  fixed: Uint8Array;
  edges: Edge[];
  faces: Face[];
  /** Optional rendering-only line segments for 1D manifolds like strings */
  stringGroups?: number[][];
  /** Optional 4D coordinates (4 floats per vertex: x,y,z,w) for live 4D rotation projection */
  positions4D?: Float32Array;
  /** Optional strut edge index pairs rendered as luminous vibrating beams */
  beamEdges?: [number, number][];
  /** Optional junction / anchor vertices highlighted in brass */
  cornerVertices?: number[];
  /** Optional ring of vertices highlighting the wormhole throat */
  throatRing?: number[];
  pickups: [number, number];
  curvature: number;
  warp: number;
  referenceRatios: ReferenceRatio[];
  hasDcMode: boolean;
}

export interface EigenMode {
  index: number;
  eigenvalue: number;
  ratio: number;
  shape: Float32Array;
  rmsAmplitude: number;
}

export interface EigenSpectrum {
  fundamentalEigenvalue: number;
  dcModeCount: number;
  modes: EigenMode[];
  solveMs: number;
}

export interface SynthParams {
  basePitchHz: number;
  hardness: number; // 0..1
  damping: number; // 0..1 (0 = long sustain, 1 = short dead)
  nonlinearity: number; // 0..1 (Kirchhoff + shear-thickening)
  reverb: number; // 0..1
  pickupSpread: number; // 0..1
  volume: number; // 0..1
  curvature: number;
  warp: number;
}

export interface ManifoldCSR {
  vertexCount: number;
  rowPtr: Int32Array;
  colIdx: Int32Array;
  weights: Float32Array;
  invAreas: Float32Array;
  fixed: Uint8Array;
  lambdaBound: number;
}

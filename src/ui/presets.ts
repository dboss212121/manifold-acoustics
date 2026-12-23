import type { ManifoldId, SynthParams } from '../math/types';

export interface Preset {
  id: string;
  name: string;
  manifold: ManifoldId;
  description: string;
  params: SynthParams;
}

export const PRESETS: Preset[] = [
  {
    id: 'poincare-gong',
    name: 'Poincaré Gong',
    manifold: 'hyperbolic-drum',
    description: 'Negatively curved drumhead with flared hyperbolic overtones',
    params: {
      basePitchHz: 124,
      hardness: 0.56,
      damping: 0.22,
      nonlinearity: 0.24,
      reverb: 0.42,
      pickupSpread: 0.88,
      volume: 0.82,
      curvature: -3.2,
      warp: 0.0,
    },
  },
  {
    id: 'euclidean-timpani',
    name: 'Euclidean Timpani (Ref)',
    manifold: 'hyperbolic-drum',
    description: 'Flat K = 0 reference matching analytical Bessel zeros',
    params: {
      basePitchHz: 110,
      hardness: 0.48,
      damping: 0.26,
      nonlinearity: 0.12,
      reverb: 0.30,
      pickupSpread: 0.75,
      volume: 0.80,
      curvature: 0.0,
      warp: 0.0,
    },
  },
  {
    id: 'spherical-temple-bell',
    name: 'Spherical Temple Bell',
    manifold: 'hyperbolic-drum',
    description: 'Positively curved dome pulling overtones brighter & tighter',
    params: {
      basePitchHz: 165,
      hardness: 0.74,
      damping: 0.18,
      nonlinearity: 0.16,
      reverb: 0.48,
      pickupSpread: 0.92,
      volume: 0.78,
      curvature: 1.35,
      warp: 0.05,
    },
  },
  {
    id: 'klein-glass-vessel',
    name: 'Klein Glass Vessel',
    manifold: 'klein-bottle',
    description: 'Non-orientable closed bottle with hollow singing partials',
    params: {
      basePitchHz: 146.8,
      hardness: 0.66,
      damping: 0.2,
      nonlinearity: 0.18,
      reverb: 0.5,
      pickupSpread: 0.95,
      volume: 0.80,
      curvature: -1.1,
      warp: 0.12,
    },
  },
  {
    id: 'mobius-bronze-chime',
    name: 'Möbius Bronze Chime',
    manifold: 'mobius-ribbon',
    description: 'Single-sided half-twist ribbon with shimmering beating pairs',
    params: {
      basePitchHz: 196,
      hardness: 0.7,
      damping: 0.16,
      nonlinearity: 0.14,
      reverb: 0.46,
      pickupSpread: 0.9,
      volume: 0.78,
      curvature: -1.8,
      warp: 0.0,
    },
  },
  {
    id: 'oobleck-harp',
    name: 'Oobleck Harp',
    manifold: 'non-newtonian-strings',
    description: 'Six coupled strings bathed in shear-thickening fluid',
    params: {
      basePitchHz: 130.8,
      hardness: 0.62,
      damping: 0.2,
      nonlinearity: 0.68,
      reverb: 0.36,
      pickupSpread: 0.85,
      volume: 0.82,
      curvature: -0.6,
      warp: 0.14,
    },
  },
];

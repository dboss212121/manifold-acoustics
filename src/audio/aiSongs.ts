import type { ManifoldId, ManifoldMesh, SynthParams } from '../math/types';

export type StrikeTarget =
  | 'center'
  | 'rim'
  | 'corner'
  | 'upper'
  | 'lower'
  | 'lobeA'
  | 'lobeB'
  | 'lobeC'
  | 'string'
  | 'walk';

export type SongEvent =
  | {
      time: number;
      type: 'strike';
      target: StrikeTarget;
      index?: number;
      velocity: number;
      hardness?: number;
    }
  | {
      time: number;
      type: 'note';
      midi: number;
      duration: number;
      velocity: number;
      strikePos?: number;
    }
  | {
      time: number;
      type: 'mode';
      modeIndex: number;
      amplitude: number;
    }
  | {
      time: number;
      type: 'param';
      params: Partial<SynthParams>;
      rebuild?: boolean;
      sectionLabel?: string;
    };

export interface SongDefinition {
  manifold: ManifoldId;
  title: string;
  style: string;
  bpm: number;
  durationSec: number;
  initialParams: SynthParams;
  events: SongEvent[];
}

export interface SongCallbacks {
  onStrike: (target: StrikeTarget, index: number | undefined, velocity: number, hardness?: number) => void;
  onNoteOn: (midi: number, velocity: number, strikePos: number) => void;
  onNoteOff: (midi: number) => void;
  onMode: (modeIndex: number, amplitude: number) => void;
  onParam: (params: Partial<SynthParams>, rebuild: boolean, sectionLabel?: string) => void;
  onProgress: (elapsed: number, duration: number, sectionLabel: string, playing: boolean) => void;
  onEnded: () => void;
}

function finalizeEvents(events: SongEvent[]): SongEvent[] {
  return [...events].sort((a, b) => a.time - b.time);
}

function nearestFree(mesh: ManifoldMesh, tx: number, ty: number, tz: number): number {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < mesh.vertexCount; i++) {
    if (mesh.fixed[i]) continue;
    const dx = mesh.positions[i * 3] - tx;
    const dy = mesh.positions[i * 3 + 1] - ty;
    const dz = mesh.positions[i * 3 + 2] - tz;
    const d = dx * dx + dy * dy + dz * dz;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

/**
 * Resolves a symbolic AI-song strike target onto a valid, non-fixed vertex index
 * on the currently loaded manifold mesh.
 */
export function resolveStrikeTarget(mesh: ManifoldMesh, target: StrikeTarget, index = 0): number {
  const N = mesh.vertexCount;
  const freeIndices: number[] = [];
  for (let i = 0; i < N; i++) {
    if (!mesh.fixed[i]) freeIndices.push(i);
  }
  if (freeIndices.length === 0) return 0;

  switch (target) {
    case 'center': {
      if (mesh.id === 'hyperbolic-drum') return 0;
      if (mesh.id === 'tesseract') return 0;
      if (mesh.id === 'wormhole') return mesh.pickups[0];
      return nearestFree(mesh, 0, 0, 0);
    }
    case 'rim': {
      if (mesh.id === 'hyperbolic-drum') {
        // Outer-most free ring (ring 7 on R=8 drum: indices 1 + 6*20 .. 1 + 7*20 - 1)
        const sector = Math.abs(index) % 20;
        const idx = 1 + 6 * 20 + sector;
        if (idx < N && !mesh.fixed[idx]) return idx;
      }
      // Fallback: pick farthest free vertex near requested angle
      const angle = ((index % 12) / 12) * Math.PI * 2;
      return nearestFree(mesh, Math.cos(angle) * 0.85, 0, Math.sin(angle) * 0.85);
    }
    case 'corner': {
      if (mesh.cornerVertices && mesh.cornerVertices.length > 0) {
        const freeCorners = mesh.cornerVertices.filter((vi) => !mesh.fixed[vi]);
        if (freeCorners.length > 0) {
          return freeCorners[Math.abs(index) % freeCorners.length];
        }
      }
      return freeIndices[Math.abs(index * 7) % freeIndices.length];
    }
    case 'upper': {
      if (mesh.id === 'wormhole') {
        const sector = (3 + Math.abs(index) * 3) % 20;
        const vi = 6 * 20 + sector;
        if (vi < N && !mesh.fixed[vi]) return vi;
      }
      return mesh.pickups[0] !== undefined && !mesh.fixed[mesh.pickups[0]] ? mesh.pickups[0] : freeIndices[0];
    }
    case 'lower': {
      if (mesh.id === 'wormhole') {
        const sector = (13 + Math.abs(index) * 3) % 20;
        const vi = 2 * 20 + sector;
        if (vi < N && !mesh.fixed[vi]) return vi;
      }
      return mesh.pickups[1] !== undefined && !mesh.fixed[mesh.pickups[1]]
        ? mesh.pickups[1]
        : freeIndices[freeIndices.length - 1];
    }
    case 'lobeA': {
      return nearestFree(mesh, 0.0, 0.0, -0.58);
    }
    case 'lobeB': {
      return nearestFree(mesh, -0.52, 0.0, 0.34);
    }
    case 'lobeC': {
      return nearestFree(mesh, 0.52, 0.0, 0.34);
    }
    case 'string': {
      if (mesh.stringGroups && mesh.stringGroups.length > 0) {
        const s = Math.abs(index) % mesh.stringGroups.length;
        const grp = mesh.stringGroups[s];
        const frac = 0.28 + ((Math.abs(index) * 0.13) % 0.44);
        const nodePos = Math.min(grp.length - 2, Math.max(1, Math.round(grp.length * frac)));
        return grp[nodePos];
      }
      return freeIndices[Math.abs(index * 11) % freeIndices.length];
    }
    case 'walk': {
      return freeIndices[Math.abs(index * 5) % freeIndices.length];
    }
  }
}

// ---------- Composition Builders ----------

function buildHyperbolicDrumSong(): SongDefinition {
  const bpm = 108;
  const beat = 60 / bpm; // 0.555s
  const events: SongEvent[] = [];

  // D Dorian: D, E, F, G, A, B, C
  const melodyA = [62, 65, 69, 67, 65, 64, 62, 60, 62, 67, 69, 72, 69, 67, 65, 64];
  const bassD = [50, 50, 55, 55, 57, 57, 53, 55];

  // Intro (beats 0..15): Flat Euclidean timpani K = 0.0
  events.push({
    time: 0,
    type: 'param',
    params: { curvature: 0.0, warp: 0.0, basePitchHz: 110, hardness: 0.52, damping: 0.26, nonlinearity: 0.16 },
    rebuild: true,
    sectionLabel: 'Euclidean Timpani',
  });
  for (let b = 0; b < 16; b++) {
    const t = b * beat;
    if (b % 4 === 0) events.push({ time: t, type: 'strike', target: 'center', velocity: 0.86, hardness: 0.42 });
    if (b % 4 === 2) events.push({ time: t, type: 'strike', target: 'rim', index: b, velocity: 0.62, hardness: 0.72 });
    if (b % 2 === 1) events.push({ time: t + beat * 0.5, type: 'strike', target: 'rim', index: b + 5, velocity: 0.42 });
    if (b >= 8 && b % 2 === 0) {
      events.push({ time: t, type: 'mode', modeIndex: (b / 2) % 4, amplitude: 0.58 });
    }
  }

  // Theme A (beats 16..55): Timpani groove + D Dorian melody
  events.push({ time: 16 * beat, type: 'param', params: { hardness: 0.62 }, sectionLabel: 'Dorian Groove' });
  for (let b = 16; b < 56; b++) {
    const t = b * beat;
    const local = b - 16;
    if (local % 4 === 0) {
      events.push({ time: t, type: 'strike', target: 'center', velocity: 0.9, hardness: 0.48 });
      events.push({ time: t, type: 'note', midi: bassD[Math.floor(local / 4) % bassD.length], duration: beat * 3.1, velocity: 0.66, strikePos: 0.24 });
    }
    if (local % 4 === 2 || local % 4 === 3) {
      events.push({ time: t, type: 'strike', target: 'rim', index: local * 3, velocity: 0.58, hardness: 0.78 });
    }
    if (local % 2 === 1) {
      events.push({ time: t + beat * 0.5, type: 'strike', target: 'rim', index: local + 9, velocity: 0.36 });
    }
    const mel = melodyA[local % melodyA.length];
    if (local % 2 === 0) {
      events.push({ time: t, type: 'note', midi: mel, duration: beat * 1.45, velocity: 0.72, strikePos: 0.42 });
    } else if (local % 8 === 7) {
      events.push({ time: t + beat * 0.5, type: 'note', midi: mel + 2, duration: beat * 0.8, velocity: 0.55, strikePos: 0.52 });
    }
  }

  // Bridge B (beats 56..91): Morph negative into Hyperbolic Poincaré Gong (K = -3.2)
  events.push({
    time: 56 * beat,
    type: 'param',
    params: { curvature: -3.2, warp: 0.14, basePitchHz: 98, damping: 0.18, nonlinearity: 0.28 },
    rebuild: true,
    sectionLabel: 'Hyperbolic Shift',
  });
  for (let b = 56; b < 92; b++) {
    const t = b * beat;
    const local = b - 56;
    if (local % 6 === 0) {
      events.push({ time: t, type: 'strike', target: 'center', velocity: 0.94, hardness: 0.36 });
      events.push({ time: t, type: 'mode', modeIndex: (local / 6) % 6, amplitude: 0.75 });
    }
    if (local % 3 === 1) {
      events.push({ time: t, type: 'strike', target: 'rim', index: local * 2, velocity: 0.52, hardness: 0.68 });
    }
    if (local % 4 === 0) {
      events.push({ time: t, type: 'note', midi: 50, duration: beat * 3.5, velocity: 0.68, strikePos: 0.2 });
      events.push({ time: t + beat * 1.5, type: 'note', midi: 62 + ((local * 3) % 7), duration: beat * 2.1, velocity: 0.58, strikePos: 0.58 });
    }
  }

  // Climax (beats 92..123): Spherical Temple Bell (K = +1.35)
  events.push({
    time: 92 * beat,
    type: 'param',
    params: { curvature: 1.35, warp: 0.04, basePitchHz: 146.8, hardness: 0.76, damping: 0.16, reverb: 0.5 },
    rebuild: true,
    sectionLabel: 'Spherical Bell Climax',
  });
  for (let b = 92; b < 124; b++) {
    const t = b * beat;
    const local = b - 92;
    if (local % 2 === 0) {
      events.push({ time: t, type: 'strike', target: local % 4 === 0 ? 'center' : 'rim', index: local, velocity: 0.85, hardness: 0.8 });
    }
    const bellNotes = [62, 69, 72, 74, 67, 74, 72, 69];
    events.push({
      time: t,
      type: 'note',
      midi: bellNotes[local % bellNotes.length],
      duration: beat * (local % 4 === 0 ? 2.6 : 1.1),
      velocity: local % 4 === 0 ? 0.8 : 0.62,
      strikePos: 0.64,
    });
    if (local % 8 === 0) {
      events.push({ time: t, type: 'note', midi: 50, duration: beat * 4.5, velocity: 0.72, strikePos: 0.18 });
    }
  }

  // Coda (beats 124..144): Return to warm Poincaré resonance
  events.push({
    time: 124 * beat,
    type: 'param',
    params: { curvature: -3.2, warp: 0.0, basePitchHz: 124, hardness: 0.44, damping: 0.14 },
    rebuild: true,
    sectionLabel: 'Resonant Coda',
  });
  events.push({ time: 124 * beat, type: 'strike', target: 'center', velocity: 0.92, hardness: 0.38 });
  events.push({ time: 126 * beat, type: 'mode', modeIndex: 0, amplitude: 0.85 });
  events.push({ time: 130 * beat, type: 'note', midi: 50, duration: 5.5, velocity: 0.68, strikePos: 0.25 });
  events.push({ time: 130.5 * beat, type: 'note', midi: 57, duration: 5.2, velocity: 0.58, strikePos: 0.45 });
  events.push({ time: 131 * beat, type: 'note', midi: 62, duration: 5.0, velocity: 0.52, strikePos: 0.62 });

  return {
    manifold: 'hyperbolic-drum',
    title: 'Saddle & Timpani',
    style: 'D Dorian · Morphing Percussion',
    bpm,
    durationSec: Math.round(145 * beat), // ~81s
    initialParams: {
      basePitchHz: 110,
      hardness: 0.52,
      damping: 0.26,
      nonlinearity: 0.16,
      reverb: 0.42,
      pickupSpread: 0.88,
      volume: 0.82,
      curvature: 0.0,
      warp: 0.0,
    },
    events: finalizeEvents(events),
  };
}

function buildKleinBottleSong(): SongDefinition {
  const bpm = 96;
  const beat = 60 / bpm; // 0.625s
  const events: SongEvent[] = [];

  // F Lydian waltz chords (3/4): Fmaj7, G/F, Em7, Dm9
  const waltzChords = [
    [53, 60, 64],
    [55, 59, 62],
    [52, 59, 62],
    [50, 57, 64],
  ];
  const melNotes = [65, 69, 71, 72, 69, 67, 64, 65, 72, 71, 69, 64];

  events.push({
    time: 0,
    type: 'param',
    params: { curvature: -1.1, warp: 0.12, basePitchHz: 146.8, hardness: 0.62, damping: 0.18, reverb: 0.52 },
    rebuild: true,
    sectionLabel: 'Glass Waltz Intro',
  });

  // 42 bars of 3/4 waltz = 126 beats (~79s)
  for (let bar = 0; bar < 42; bar++) {
    const tBar = bar * 3 * beat;
    const chord = waltzChords[bar % waltzChords.length];

    if (bar === 12) {
      events.push({
        time: tBar,
        type: 'param',
        params: { curvature: 0.85, warp: -0.18, basePitchHz: 164.8, hardness: 0.72 },
        rebuild: true,
        sectionLabel: 'Pinched Neck Inversion',
      });
    } else if (bar === 24) {
      events.push({
        time: tBar,
        type: 'param',
        params: { curvature: -2.2, warp: 0.28, basePitchHz: 138.6, hardness: 0.66 },
        rebuild: true,
        sectionLabel: 'Non-Orientable Bloom',
      });
    } else if (bar === 36) {
      events.push({
        time: tBar,
        type: 'param',
        params: { curvature: -1.1, warp: 0.12, basePitchHz: 146.8, damping: 0.14 },
        rebuild: true,
        sectionLabel: 'Vessel Coda',
      });
    }

    // Waltz bass + glass seam strikes on beats 1, 2, 3
    if (bar < 39) {
      events.push({ time: tBar, type: 'strike', target: 'walk', index: bar * 4, velocity: 0.82, hardness: 0.56 });
      events.push({ time: tBar + beat, type: 'strike', target: 'walk', index: bar * 4 + 7, velocity: 0.48, hardness: 0.76 });
      events.push({ time: tBar + 2 * beat, type: 'strike', target: 'walk', index: bar * 4 + 13, velocity: 0.52, hardness: 0.72 });
    }

    // Standing-wave eigenmode swells every 2 bars
    if (bar % 2 === 0 && bar < 38) {
      events.push({ time: tBar, type: 'mode', modeIndex: (bar / 2) % 8, amplitude: 0.72 });
    }

    // Polyphonic Lydian waltz arpeggios
    if (bar >= 4 && bar < 38) {
      events.push({ time: tBar, type: 'note', midi: chord[0], duration: beat * 2.7, velocity: 0.64, strikePos: 0.28 });
      events.push({ time: tBar + beat, type: 'note', midi: chord[1], duration: beat * 1.8, velocity: 0.5, strikePos: 0.48 });
      events.push({ time: tBar + 2 * beat, type: 'note', midi: chord[2], duration: beat * 1.4, velocity: 0.52, strikePos: 0.66 });
      if (bar >= 12) {
        const m = melNotes[bar % melNotes.length];
        events.push({ time: tBar + beat * 0.5, type: 'note', midi: m, duration: beat * 2.1, velocity: 0.62, strikePos: 0.58 });
      }
    }

    // Final ringing F Lydian chord
    if (bar === 39) {
      events.push({ time: tBar, type: 'note', midi: 53, duration: 5.2, velocity: 0.68, strikePos: 0.25 });
      events.push({ time: tBar + 0.25, type: 'note', midi: 60, duration: 4.9, velocity: 0.58, strikePos: 0.42 });
      events.push({ time: tBar + 0.5, type: 'note', midi: 64, duration: 4.6, velocity: 0.54, strikePos: 0.58 });
      events.push({ time: tBar + 0.75, type: 'note', midi: 71, duration: 4.3, velocity: 0.48, strikePos: 0.72 });
      events.push({ time: tBar + 0.1, type: 'mode', modeIndex: 2, amplitude: 0.8 });
    }
  }

  return {
    manifold: 'klein-bottle',
    title: 'Inside-Out Glass Waltz',
    style: 'F Lydian · 3/4 Non-Orientable',
    bpm,
    durationSec: Math.round(129 * beat), // ~81s
    initialParams: {
      basePitchHz: 146.8,
      hardness: 0.62,
      damping: 0.18,
      nonlinearity: 0.18,
      reverb: 0.52,
      pickupSpread: 0.95,
      volume: 0.8,
      curvature: -1.1,
      warp: 0.12,
    },
    events: finalizeEvents(events),
  };
}

function buildMobiusRibbonSong(): SongDefinition {
  const bpm = 118;
  const beat = 60 / bpm; // ~0.508s
  const events: SongEvent[] = [];

  // A Aeolian phasing pattern (3-against-4 interlocking Steve Reich vibe!)
  const arp3 = [57, 64, 67];
  const arp4 = [69, 64, 62, 60];

  events.push({
    time: 0,
    type: 'param',
    params: { curvature: -1.8, warp: 0.0, basePitchHz: 196, hardness: 0.72, damping: 0.16, reverb: 0.46 },
    rebuild: true,
    sectionLabel: 'Half-Twist Pulse',
  });

  const totalSteps = 148; // ~75s at 118 BPM
  for (let i = 0; i < totalSteps; i++) {
    const t = i * beat;

    if (i === 36) {
      events.push({
        time: t,
        type: 'param',
        params: { curvature: -0.6, warp: 0.3, basePitchHz: 220, hardness: 0.78 },
        rebuild: true,
        sectionLabel: 'Positive Twist Warp',
      });
    } else if (i === 76) {
      events.push({
        time: t,
        type: 'param',
        params: { curvature: -2.8, warp: -0.28, basePitchHz: 174.6, hardness: 0.66 },
        rebuild: true,
        sectionLabel: 'Beating Bronze Phase',
      });
    } else if (i === 116) {
      events.push({
        time: t,
        type: 'param',
        params: { curvature: -1.8, warp: 0.0, basePitchHz: 196, damping: 0.14 },
        rebuild: true,
        sectionLabel: 'Infinite Loop Coda',
      });
    }

    // Chasing strike walking around the Möbius strip continuously
    if (i < 138) {
      events.push({ time: t, type: 'strike', target: 'walk', index: i * 3, velocity: i % 4 === 0 ? 0.8 : 0.48, hardness: 0.7 });
      if (i >= 16 && i % 2 === 0) {
        events.push({ time: t + beat * 0.5, type: 'strike', target: 'walk', index: i * 3 + 19, velocity: 0.38 });
      }
    }

    if (i % 8 === 0 && i < 132) {
      events.push({ time: t, type: 'mode', modeIndex: (i / 8) % 6, amplitude: 0.65 });
    }

    // 3-against-4 melodic phasing
    if (i >= 8 && i < 134) {
      events.push({ time: t, type: 'note', midi: arp3[i % 3], duration: beat * 1.15, velocity: 0.58, strikePos: 0.32 });
      if (i >= 24) {
        events.push({ time: t + beat * 0.5, type: 'note', midi: arp4[i % 4], duration: beat * 0.9, velocity: 0.46, strikePos: 0.68 });
      }
    }

    if (i === 138) {
      events.push({ time: t, type: 'note', midi: 57, duration: 4.5, velocity: 0.68, strikePos: 0.25 });
      events.push({ time: t + 0.15, type: 'note', midi: 64, duration: 4.3, velocity: 0.58, strikePos: 0.5 });
      events.push({ time: t + 0.3, type: 'note', midi: 71, duration: 4.1, velocity: 0.52, strikePos: 0.72 });
    }
  }

  return {
    manifold: 'mobius-ribbon',
    title: 'Half-Twist Perpetual Motion',
    style: 'A Aeolian · Phasing Minimalism',
    bpm,
    durationSec: Math.round(totalSteps * beat), // ~75s
    initialParams: {
      basePitchHz: 196,
      hardness: 0.72,
      damping: 0.16,
      nonlinearity: 0.14,
      reverb: 0.46,
      pickupSpread: 0.9,
      volume: 0.78,
      curvature: -1.8,
      warp: 0.0,
    },
    events: finalizeEvents(events),
  };
}

function buildNonNewtonianStringsSong(): SongDefinition {
  const bpm = 104;
  const beat = 60 / bpm; // ~0.577s
  const events: SongEvent[] = [];

  // C Minor Pentatonic kora-inspired groove: C, Eb, F, G, Bb
  const bassLine = [48, 48, 51, 53, 55, 53, 51, 46];
  const lead = [60, 63, 65, 67, 70, 67, 65, 63, 72, 70, 67, 65, 63, 65, 60, 58];

  events.push({
    time: 0,
    type: 'param',
    params: { curvature: -0.6, warp: 0.14, basePitchHz: 130.8, hardness: 0.62, damping: 0.2, nonlinearity: 0.2 },
    rebuild: true,
    sectionLabel: 'Liquid Harp Sweep',
  });

  const totalBeats = 142; // ~82s
  for (let b = 0; b < totalBeats; b++) {
    const t = b * beat;

    if (b === 32) {
      events.push({
        time: t,
        type: 'param',
        params: { nonlinearity: 0.86, hardness: 0.78, curvature: -0.25, warp: 0.22 },
        rebuild: true,
        sectionLabel: 'Oobleck Snap Drop',
      });
    } else if (b === 76) {
      events.push({
        time: t,
        type: 'param',
        params: { curvature: 0.65, nonlinearity: 0.58, hardness: 0.7 },
        rebuild: true,
        sectionLabel: 'Stretched Tension Solo',
      });
    } else if (b === 112) {
      events.push({
        time: t,
        type: 'param',
        params: { curvature: -0.6, nonlinearity: 0.68, damping: 0.16 },
        rebuild: true,
        sectionLabel: 'Harmonic Resolve',
      });
    }

    // Sweep across ALL 6 strings!
    if (b < 134) {
      const sIdx = b < 32 ? b % 6 : [0, 2, 4, 1, 5, 3, 2, 4][b % 8];
      events.push({
        time: t,
        type: 'strike',
        target: 'string',
        index: sIdx,
        velocity: b >= 32 && b < 76 ? 0.92 : 0.76,
        hardness: b >= 32 && b < 76 ? 0.82 : 0.62,
      });
      if (b >= 32 && b % 2 === 1 && b < 112) {
        events.push({
          time: t + beat * 0.5,
          type: 'strike',
          target: 'string',
          index: (sIdx + 3) % 6,
          velocity: 0.62,
          hardness: 0.76,
        });
      }
    }

    if (b % 16 === 0 && b < 120) {
      events.push({ time: t, type: 'mode', modeIndex: (b / 16) % 5, amplitude: 0.55 });
    }

    // Modal bass + kora lead
    if (b >= 16 && b < 130) {
      if (b % 4 === 0) {
        events.push({ time: t, type: 'note', midi: bassLine[Math.floor(b / 4) % bassLine.length], duration: beat * 3.1, velocity: 0.72, strikePos: 0.22 });
      }
      if (b % 2 === 0 || (b >= 76 && b < 112)) {
        const lNote = lead[b % lead.length];
        events.push({ time: t + (b % 4 === 2 ? beat * 0.5 : 0), type: 'note', midi: lNote, duration: beat * 0.95, velocity: 0.62, strikePos: 0.54 });
      }
    }

    if (b === 134) {
      for (let s = 0; s < 6; s++) {
        events.push({ time: t + s * 0.14, type: 'strike', target: 'string', index: s, velocity: 0.78, hardness: 0.54 });
      }
      events.push({ time: t + 0.1, type: 'note', midi: 48, duration: 4.2, velocity: 0.68, strikePos: 0.22 });
      events.push({ time: t + 0.35, type: 'note', midi: 55, duration: 4.0, velocity: 0.58, strikePos: 0.45 });
      events.push({ time: t + 0.6, type: 'note', midi: 63, duration: 3.8, velocity: 0.55, strikePos: 0.65 });
    }
  }

  return {
    manifold: 'non-newtonian-strings',
    title: 'Oobleck Groove',
    style: 'C Minor · Liquid Kora Funk',
    bpm,
    durationSec: Math.round(totalBeats * beat), // ~82s
    initialParams: {
      basePitchHz: 130.8,
      hardness: 0.62,
      damping: 0.2,
      nonlinearity: 0.2,
      reverb: 0.36,
      pickupSpread: 0.85,
      volume: 0.82,
      curvature: -0.6,
      warp: 0.14,
    },
    events: finalizeEvents(events),
  };
}

function buildTesseractSong(): SongDefinition {
  const bpm = 100;
  const beat = 60 / bpm; // 0.6s
  const events: SongEvent[] = [];

  // E Lydian / quartal cathedral bell chords
  const quartal = [
    [52, 57, 62, 67],
    [54, 59, 64, 71],
    [59, 64, 69, 73],
    [56, 61, 66, 71],
  ];

  events.push({
    time: 0,
    type: 'param',
    params: { curvature: 0.0, warp: 0.0, basePitchHz: 174.6, hardness: 0.72, damping: 0.15, reverb: 0.5 },
    rebuild: true,
    sectionLabel: '4D Symmetry Lock',
  });

  const totalBeats = 142; // ~85s
  for (let b = 0; b < totalBeats; b++) {
    const t = b * beat;

    if (b === 32) {
      events.push({
        time: t,
        type: 'param',
        params: { curvature: -1.65, warp: 0.26, basePitchHz: 164.8, hardness: 0.76 },
        rebuild: true,
        sectionLabel: 'W-Axis Split (Zeeman)',
      });
    } else if (b === 72) {
      events.push({
        time: t,
        type: 'param',
        params: { curvature: 1.15, warp: -0.32, basePitchHz: 196.0, hardness: 0.82 },
        rebuild: true,
        sectionLabel: 'Inside-Out Inversion',
      });
    } else if (b === 112) {
      events.push({
        time: t,
        type: 'param',
        params: { curvature: 0.0, warp: 0.08, basePitchHz: 174.6, damping: 0.12 },
        rebuild: true,
        sectionLabel: 'Hypercube Return',
      });
    }

    // Strike 4-way hypercube corners!
    if (b < 132) {
      if (b % 2 === 0) {
        events.push({ time: t, type: 'strike', target: 'corner', index: b / 2, velocity: b % 4 === 0 ? 0.88 : 0.62, hardness: 0.74 });
      }
      if (b >= 32 && b % 4 === 3) {
        events.push({ time: t + beat * 0.5, type: 'strike', target: 'corner', index: b + 5, velocity: 0.48, hardness: 0.82 });
      }
    }

    if (b % 8 === 0 && b < 128) {
      events.push({ time: t, type: 'mode', modeIndex: (b / 8) % 6, amplitude: 0.72 });
    }

    // Quartal glass-bell arpeggios & cathedral chords
    const chord = quartal[Math.floor(b / 8) % quartal.length];
    if (b >= 8 && b < 132) {
      if (b % 8 === 0) {
        events.push({ time: t, type: 'note', midi: chord[0], duration: beat * 5.2, velocity: 0.68, strikePos: 0.25 });
        events.push({ time: t + 0.1, type: 'note', midi: chord[1], duration: beat * 4.8, velocity: 0.56, strikePos: 0.42 });
      }
      if (b % 2 === 1) {
        events.push({ time: t, type: 'note', midi: chord[2 + (Math.floor(b / 2) % 2)], duration: beat * 1.9, velocity: 0.54, strikePos: 0.66 });
      }
    }

    if (b === 132) {
      events.push({ time: t, type: 'strike', target: 'corner', index: 0, velocity: 0.9, hardness: 0.62 });
      events.push({ time: t + 0.08, type: 'note', midi: 52, duration: 5.5, velocity: 0.72, strikePos: 0.22 });
      events.push({ time: t + 0.22, type: 'note', midi: 59, duration: 5.2, velocity: 0.62, strikePos: 0.44 });
      events.push({ time: t + 0.36, type: 'note', midi: 66, duration: 5.0, velocity: 0.56, strikePos: 0.64 });
      events.push({ time: t + 0.5, type: 'note', midi: 71, duration: 4.8, velocity: 0.5, strikePos: 0.78 });
    }
  }

  return {
    manifold: 'tesseract',
    title: 'Zeeman Cathedral',
    style: 'E Lydian · 4D Bell Symmetry',
    bpm,
    durationSec: Math.round(totalBeats * beat), // ~85s
    initialParams: {
      basePitchHz: 174.6,
      hardness: 0.72,
      damping: 0.15,
      nonlinearity: 0.16,
      reverb: 0.5,
      pickupSpread: 0.92,
      volume: 0.82,
      curvature: 0.0,
      warp: 0.0,
    },
    events: finalizeEvents(events),
  };
}

function buildWormholeSong(): SongDefinition {
  const bpm = 92;
  const beat = 60 / bpm; // ~0.652s
  const events: SongEvent[] = [];

  // G Phrygian / Minor: G, Ab, Bb, C, D, Eb, F
  const choirBass = [55, 56, 51, 50];
  const choirMel = [67, 68, 70, 72, 70, 68, 67, 65, 63, 65, 67, 62];

  events.push({
    time: 0,
    type: 'param',
    params: { curvature: -3.0, warp: 0.04, basePitchHz: 116.5, hardness: 0.52, damping: 0.17, reverb: 0.56 },
    rebuild: true,
    sectionLabel: 'Pinched Throat Duet',
  });

  const totalBeats = 132; // ~86s
  for (let b = 0; b < totalBeats; b++) {
    const t = b * beat;

    if (b === 36) {
      events.push({
        time: t,
        type: 'param',
        params: { curvature: 1.2, warp: -0.18, basePitchHz: 130.8, hardness: 0.62 },
        rebuild: true,
        sectionLabel: 'Wide Horizon Opening',
      });
    } else if (b === 76) {
      events.push({
        time: t,
        type: 'param',
        params: { curvature: -2.2, warp: 0.24, basePitchHz: 110.0, hardness: 0.58 },
        rebuild: true,
        sectionLabel: 'Asymmetric Tunnel',
      });
    } else if (b === 108) {
      events.push({
        time: t,
        type: 'param',
        params: { curvature: -3.1, warp: 0.0, basePitchHz: 116.5, damping: 0.14 },
        rebuild: true,
        sectionLabel: 'Event Horizon Fade',
      });
    }

    // Ping-pong stereo duet between Upper (L ear) and Lower (R ear) universes!
    if (b < 122) {
      const isUpper = b % 2 === 0;
      events.push({
        time: t,
        type: 'strike',
        target: isUpper ? 'upper' : 'lower',
        index: b,
        velocity: b % 4 === 0 ? 0.9 : 0.72,
        hardness: isUpper ? 0.5 : 0.68,
      });
    }

    if (b % 8 === 0 && b < 118) {
      events.push({ time: t, type: 'mode', modeIndex: b % 2 === 0 ? 1 : (b / 8) % 5, amplitude: 0.76 });
    }

    if (b >= 8 && b < 120) {
      if (b % 8 === 0) {
        const bass = choirBass[Math.floor(b / 8) % choirBass.length];
        events.push({ time: t, type: 'note', midi: bass, duration: beat * 6.5, velocity: 0.7, strikePos: 0.22 });
        events.push({ time: t + 0.12, type: 'note', midi: bass + 7, duration: beat * 6.0, velocity: 0.54, strikePos: 0.48 });
      }
      if (b % 4 === 2) {
        events.push({ time: t, type: 'note', midi: choirMel[Math.floor(b / 4) % choirMel.length], duration: beat * 3.1, velocity: 0.58, strikePos: 0.64 });
      }
    }

    if (b === 122) {
      events.push({ time: t, type: 'strike', target: 'upper', index: 0, velocity: 0.92, hardness: 0.45 });
      events.push({ time: t + 0.25, type: 'strike', target: 'lower', index: 1, velocity: 0.82, hardness: 0.52 });
      events.push({ time: t + 0.1, type: 'note', midi: 55, duration: 5.5, velocity: 0.68, strikePos: 0.28 });
      events.push({ time: t + 0.35, type: 'note', midi: 62, duration: 5.2, velocity: 0.56, strikePos: 0.52 });
      events.push({ time: t + 0.6, type: 'note', midi: 67, duration: 4.9, velocity: 0.52, strikePos: 0.7 });
    }
  }

  return {
    manifold: 'wormhole',
    title: 'Binaural Crossing',
    style: 'G Phrygian · Dual-Universe Duet',
    bpm,
    durationSec: Math.round(totalBeats * beat), // ~86s
    initialParams: {
      basePitchHz: 116.5,
      hardness: 0.52,
      damping: 0.17,
      nonlinearity: 0.14,
      reverb: 0.56,
      pickupSpread: 0.95,
      volume: 0.82,
      curvature: -3.0,
      warp: 0.04,
    },
    events: finalizeEvents(events),
  };
}

function buildSierpinskiSong(): SongDefinition {
  const bpm = 122;
  const beat = 60 / bpm; // ~0.492s
  const events: SongEvent[] = [];

  // Hirajoshi / Pelog-inspired scale: C, Db, F, G, Ab
  const kotekan = [60, 61, 65, 67, 68, 67, 65, 61];
  const lobes: StrikeTarget[] = ['lobeA', 'lobeB', 'lobeC'];

  events.push({
    time: 0,
    type: 'param',
    params: { curvature: -0.8, warp: 0.08, basePitchHz: 138.6, hardness: 0.68, damping: 0.19, reverb: 0.45 },
    rebuild: true,
    sectionLabel: 'Cantor Kotekan Intro',
  });

  const totalBeats = 156; // ~77s
  for (let b = 0; b < totalBeats; b++) {
    const t = b * beat;

    if (b === 40) {
      events.push({
        time: t,
        type: 'param',
        params: { curvature: 1.15, warp: -0.24, basePitchHz: 155.6, hardness: 0.78 },
        rebuild: true,
        sectionLabel: 'Dome Lattice Shift',
      });
    } else if (b === 84) {
      events.push({
        time: t,
        type: 'param',
        params: { curvature: -2.3, warp: 0.3, basePitchHz: 123.5, hardness: 0.62, nonlinearity: 0.34 },
        rebuild: true,
        sectionLabel: 'Hyperbolic Gamelan Peak',
      });
    } else if (b === 128) {
      events.push({
        time: t,
        type: 'param',
        params: { curvature: -0.8, warp: 0.08, basePitchHz: 138.6, damping: 0.15 },
        rebuild: true,
        sectionLabel: 'Recursive Coda',
      });
    }

    // Interlocking 3-lobe gamelan rhythm
    if (b < 146) {
      events.push({ time: t, type: 'strike', target: lobes[b % 3], velocity: b % 4 === 0 ? 0.88 : 0.62, hardness: 0.72 });
      if (b >= 16 && b % 2 === 1) {
        events.push({ time: t + beat * 0.5, type: 'strike', target: lobes[(b + 1) % 3], velocity: 0.46, hardness: 0.8 });
      }
    }

    // Deep gong mode swell every 12 beats
    if (b % 12 === 0 && b < 140) {
      events.push({ time: t, type: 'mode', modeIndex: (b / 12) % 6, amplitude: 0.7 });
    }

    // Pelog/Hirajoshi interlocking melody
    if (b >= 12 && b < 146) {
      if (b % 8 === 0) {
        events.push({ time: t, type: 'note', midi: 48 + (b % 16 === 0 ? 0 : 7), duration: beat * 5.2, velocity: 0.68, strikePos: 0.22 });
      }
      events.push({
        time: t + (b % 4 === 3 ? beat * 0.5 : 0),
        type: 'note',
        midi: kotekan[b % kotekan.length] + (b >= 84 && b < 128 && b % 2 === 0 ? 12 : 0),
        duration: beat * 0.85,
        velocity: b % 4 === 0 ? 0.66 : 0.48,
        strikePos: 0.56,
      });
    }

    if (b === 146) {
      events.push({ time: t, type: 'strike', target: 'lobeA', velocity: 0.9, hardness: 0.6 });
      events.push({ time: t + 0.12, type: 'strike', target: 'lobeB', velocity: 0.78, hardness: 0.65 });
      events.push({ time: t + 0.24, type: 'strike', target: 'lobeC', velocity: 0.74, hardness: 0.65 });
      events.push({ time: t + 0.1, type: 'note', midi: 48, duration: 4.5, velocity: 0.7, strikePos: 0.28 });
      events.push({ time: t + 0.28, type: 'note', midi: 55, duration: 4.3, velocity: 0.6, strikePos: 0.52 });
      events.push({ time: t + 0.46, type: 'note', midi: 61, duration: 4.1, velocity: 0.5, strikePos: 0.72 });
    }
  }

  return {
    manifold: 'sierpinski',
    title: 'Cantor Gamelan',
    style: 'Hirajoshi · 3-Lobe Kotekan',
    bpm,
    durationSec: Math.round(totalBeats * beat), // ~77s
    initialParams: {
      basePitchHz: 138.6,
      hardness: 0.68,
      damping: 0.19,
      nonlinearity: 0.22,
      reverb: 0.45,
      pickupSpread: 0.88,
      volume: 0.82,
      curvature: -0.8,
      warp: 0.08,
    },
    events: finalizeEvents(events),
  };
}

export const AI_SONGS: Record<ManifoldId, SongDefinition> = {
  'hyperbolic-drum': buildHyperbolicDrumSong(),
  'klein-bottle': buildKleinBottleSong(),
  'mobius-ribbon': buildMobiusRibbonSong(),
  'non-newtonian-strings': buildNonNewtonianStringsSong(),
  tesseract: buildTesseractSong(),
  wormhole: buildWormholeSong(),
  sierpinski: buildSierpinskiSong(),
};

export function formatSongTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem.toString().padStart(2, '0')}`;
}

export class AiSongPlayer {
  private callbacks: SongCallbacks;
  private playing = false;
  private currentSong: SongDefinition | null = null;
  private startPerfMs = 0;
  private nextEventIdx = 0;
  private timerId: number | null = null;
  private noteOffTimers = new Set<number>();
  private activeMidis = new Set<number>();
  private sectionLabel = '';

  constructor(callbacks: SongCallbacks) {
    this.callbacks = callbacks;
  }

  isPlaying(): boolean {
    return this.playing;
  }

  getActiveManifold(): ManifoldId | null {
    return this.playing && this.currentSong ? this.currentSong.manifold : null;
  }

  getProgress(): { elapsed: number; duration: number; sectionLabel: string } {
    if (!this.currentSong) return { elapsed: 0, duration: 0, sectionLabel: '' };
    const elapsed = this.playing ? (performance.now() - this.startPerfMs) / 1000 : 0;
    return {
      elapsed: Math.min(this.currentSong.durationSec, elapsed),
      duration: this.currentSong.durationSec,
      sectionLabel: this.sectionLabel,
    };
  }

  play(manifoldId: ManifoldId): void {
    this.stop(false);
    const song = AI_SONGS[manifoldId];
    if (!song) return;

    this.currentSong = song;
    this.playing = true;
    this.nextEventIdx = 0;
    this.startPerfMs = performance.now();
    this.sectionLabel = 'Intro';

    // Apply initial song preset cleanly before dispatching events
    this.callbacks.onParam({ ...song.initialParams }, true, 'Intro');
    this.callbacks.onProgress(0, song.durationSec, this.sectionLabel, true);

    this.timerId = window.setInterval(() => this.tick(), 25);
  }

  stop(notify = true): void {
    if (this.timerId !== null) {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }
    for (const id of this.noteOffTimers) {
      window.clearTimeout(id);
    }
    this.noteOffTimers.clear();
    for (const midi of this.activeMidis) {
      this.callbacks.onNoteOff(midi);
    }
    this.activeMidis.clear();

    const wasPlaying = this.playing;
    this.playing = false;
    const dur = this.currentSong?.durationSec ?? 0;
    this.currentSong = null;
    this.sectionLabel = '';

    if (notify && wasPlaying) {
      this.callbacks.onProgress(0, dur, '', false);
    }
  }

  private tick(): void {
    if (!this.playing || !this.currentSong) return;
    const elapsed = (performance.now() - this.startPerfMs) / 1000;
    const events = this.currentSong.events;

    while (this.nextEventIdx < events.length && events[this.nextEventIdx].time <= elapsed) {
      const ev = events[this.nextEventIdx++];
      switch (ev.type) {
        case 'strike': {
          this.callbacks.onStrike(ev.target, ev.index, ev.velocity, ev.hardness);
          break;
        }
        case 'note': {
          this.activeMidis.add(ev.midi);
          this.callbacks.onNoteOn(ev.midi, ev.velocity, ev.strikePos ?? 0.42);
          const midi = ev.midi;
          const offId = window.setTimeout(() => {
            this.noteOffTimers.delete(offId);
            this.activeMidis.delete(midi);
            this.callbacks.onNoteOff(midi);
          }, Math.max(80, Math.round(ev.duration * 1000)));
          this.noteOffTimers.add(offId);
          break;
        }
        case 'mode': {
          this.callbacks.onMode(ev.modeIndex, ev.amplitude);
          break;
        }
        case 'param': {
          if (ev.sectionLabel) this.sectionLabel = ev.sectionLabel;
          this.callbacks.onParam(ev.params, !!ev.rebuild, ev.sectionLabel);
          break;
        }
      }
    }

    if (elapsed >= this.currentSong.durationSec) {
      this.stop(true);
      this.callbacks.onEnded();
      return;
    }

    this.callbacks.onProgress(elapsed, this.currentSong.durationSec, this.sectionLabel, true);
  }
}

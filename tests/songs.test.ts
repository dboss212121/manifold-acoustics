import { describe, expect, it } from 'vitest';
import { AI_SONGS, resolveStrikeTarget, type StrikeTarget } from '../src/audio/aiSongs';
import { buildManifold } from '../src/math/manifolds';
import type { ManifoldId } from '../src/math/types';

const ALL_MANIFOLDS: ManifoldId[] = [
  'hyperbolic-drum',
  'klein-bottle',
  'mobius-ribbon',
  'non-newtonian-strings',
  'tesseract',
  'wormhole',
  'sierpinski',
];

const ALL_TARGETS: StrikeTarget[] = [
  'center',
  'rim',
  'corner',
  'upper',
  'lower',
  'lobeA',
  'lobeB',
  'lobeC',
  'string',
  'walk',
];

describe('AI Music Presets (All 7 Shapes)', () => {
  for (const id of ALL_MANIFOLDS) {
    it(`${id} has a valid 1-2 minute composition with strikes, notes, modes, and geometry morphs`, () => {
      const song = AI_SONGS[id];
      expect(song).toBeDefined();
      expect(song.manifold).toBe(id);
      expect(song.title.length).toBeGreaterThan(2);
      expect(song.durationSec).toBeGreaterThanOrEqual(60);
      expect(song.durationSec).toBeLessThanOrEqual(115);

      let prevTime = -1;
      let strikeCount = 0;
      let noteCount = 0;
      let modeCount = 0;
      let paramCount = 0;

      for (const ev of song.events) {
        expect(ev.time).toBeGreaterThanOrEqual(0);
        expect(ev.time).toBeLessThanOrEqual(song.durationSec + 2);
        expect(ev.time).toBeGreaterThanOrEqual(prevTime);
        prevTime = ev.time;

        if (ev.type === 'strike') {
          strikeCount++;
          expect(ev.velocity).toBeGreaterThan(0);
          expect(ev.velocity).toBeLessThanOrEqual(1.0);
        } else if (ev.type === 'note') {
          noteCount++;
          expect(ev.midi).toBeGreaterThanOrEqual(36);
          expect(ev.midi).toBeLessThanOrEqual(84);
          expect(ev.duration).toBeGreaterThan(0);
          expect(ev.velocity).toBeGreaterThan(0);
          expect(ev.velocity).toBeLessThanOrEqual(1.0);
        } else if (ev.type === 'mode') {
          modeCount++;
          expect(ev.modeIndex).toBeGreaterThanOrEqual(0);
          expect(ev.amplitude).toBeGreaterThan(0);
        } else if (ev.type === 'param') {
          paramCount++;
          if (ev.params.curvature !== undefined) {
            expect(ev.params.curvature).toBeGreaterThanOrEqual(-4.8);
            expect(ev.params.curvature).toBeLessThanOrEqual(2.0);
          }
          if (ev.params.warp !== undefined) {
            expect(ev.params.warp).toBeGreaterThanOrEqual(-0.5);
            expect(ev.params.warp).toBeLessThanOrEqual(0.5);
          }
        }
      }

      expect(strikeCount).toBeGreaterThanOrEqual(15);
      expect(noteCount).toBeGreaterThanOrEqual(10);
      expect(modeCount).toBeGreaterThanOrEqual(2);
      expect(paramCount).toBeGreaterThanOrEqual(2);
    });

    it(`resolveStrikeTarget resolves every target to a valid free vertex on ${id}`, () => {
      const mesh = buildManifold(id, -1.0, 0.08);
      for (const target of ALL_TARGETS) {
        for (let idx = 0; idx < 6; idx++) {
          const vi = resolveStrikeTarget(mesh, target, idx);
          expect(vi).toBeGreaterThanOrEqual(0);
          expect(vi).toBeLessThan(mesh.vertexCount);
          expect(mesh.fixed[vi]).toBe(0);
        }
      }
    });
  }
});

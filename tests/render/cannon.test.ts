import { describe, expect, it } from 'vitest';
import type { ForcePart } from '../../src/model/types';
import { drawPartBody, type Textures } from '../../src/render/textures';
import { recordingContext } from '../helpers/canvas';
import { force } from '../helpers/courses';

/** Draws a cannon of the given size in its local frame and returns the calls. */
function drawCannon(w: number, h: number) {
  const { ctx, calls } = recordingContext();
  const part: ForcePart = { ...force('cannon', 0, 0, 0, 'c'), w, h };
  drawPartBody(ctx, part, {} as Textures, 40);
  const nums = (name: string) => calls.filter((c) => c.name === name).map((c) => c.args as number[]);
  return { tube: nums('roundRect'), muzzle: nums('ellipse'), hub: nums('arc') };
}

describe('the cannon drawing', () => {
  const eps = 1e-9;

  it('[REQ-PRT-07] the muzzle and the axle stay inside the tube at any size, without overlapping', () => {
    for (const [w, h] of [[1.2, 0.5], [0.5, 0.5], [0.2, 0.2], [9, 0.2], [0.3, 1], [0.2, 9]]) {
      const { tube, muzzle, hub } = drawCannon(w, h);
      const [[tx, ty, tw, th, corner]] = tube;
      expect([tx, ty, tw, th]).toEqual([-w / 2, -h / 2, w, h]);
      expect(corner).toBeLessThanOrEqual(Math.min(w, h) / 2 + eps);

      const [[mx, my, rx, ry]] = muzzle;
      expect(mx + rx).toBeLessThanOrEqual(w / 2 + eps);
      expect(mx - rx).toBeGreaterThanOrEqual(-w / 2 - eps);
      expect(Math.abs(my) + ry).toBeLessThanOrEqual(h / 2 + eps);

      const [[ax, ay, r]] = hub;
      expect(r).toBeGreaterThan(0);
      expect(ax - r).toBeGreaterThanOrEqual(-w / 2 - eps);
      expect(ax + r).toBeLessThanOrEqual(mx - rx + eps); // the axle sits behind the muzzle
      expect(Math.abs(ay) + r).toBeLessThanOrEqual(h / 2 + eps);
    }
  });

  it('[REQ-PRT-07] the default cannon looks as before', () => {
    const { tube, muzzle, hub } = drawCannon(1.2, 0.5);
    expect(tube[0][4]).toBeCloseTo(0.5 * 0.3);
    expect(muzzle[0].slice(0, 4).map((n) => +n.toFixed(6))).toEqual([0.6 - 0.5 * 0.15, 0, 0.5 * 0.12, 0.5 * 0.38]);
    expect(hub[0].slice(0, 3).map((n) => +n.toFixed(6))).toEqual([-0.6 + 0.25, 0, 0.5 * 0.32]);
  });
});

import { beforeAll, describe, expect, it } from 'vitest';
import type { Part } from '../../src/model/types';
import { initPhysics } from '../../src/physics/rapier';
import { computeGhosts } from '../../src/sim/ghosts';
import { course, domino, fixed, floor, force, free } from '../helpers/courses';

beforeAll(initPhysics);

describe('computeGhosts', () => {
  it('[REQ-EDT-08] an upright domino on a floor has no ghost', () => {
    expect(computeGhosts(course([floor(10), domino(4.5, 10, 0, 'd')]))).toEqual([]);
  });
  it('[REQ-EDT-08][AG-02] a domino tilted 20° gets a ghost lying down', () => {
    const g = computeGhosts(course([floor(10), domino(4.5, 10, (20 * Math.PI) / 180, 'd')]));
    expect(g).toHaveLength(1); expect(g[0].partId).toBe('d'); expect(Math.abs(g[0].pose!.angle)).toBeGreaterThan(1.2);
  });
  it('[REQ-EDT-08] a free part in mid-air gets a ghost resting lower', () => {
    const g = computeGhosts(course([floor(10), free('rect', 4.5, 5, 1, 0.2, 0, [], 'm')]));
    expect(g[0].pose!.y).toBeGreaterThan(9.5);
  });
  it('[REQ-EDT-08] a resting part whose angle is a full turn away from the engine angle has no ghost', () => {
    for (const a of [2 * Math.PI, Math.PI, -Math.PI, 4 * Math.PI]) {
      expect(computeGhosts(course([floor(10), domino(4.5, 10, a, 'd')]))).toEqual([]);
    }
  });
  it('[REQ-EDT-08] a free part that falls out of the course has a null ghost', () => {
    expect(computeGhosts(course([free('rect', 4.5, 30, 1, 0.2, 0, [], 'm')]))).toEqual([{ partId: 'm', pose: null }]);
  });
  it('[REQ-EDT-08] fixed and force parts never get ghosts', () => {
    expect(computeGhosts(course([fixed('rect', 4.5, 5, 1, 0.2), force('fan', 2, 5)]))).toEqual([]);
  });
  it('[REQ-ENV-04] 150 parts are evaluated within 200 ms', () => {
    const parts: Part[] = [];
    for (let i = 0; i < 15; i++) { parts.push(floor(5 + i * 2.2, `f${i}`)); for (let k = 0; k < 9; k++) parts.push(domino(0.5 + k, 5 + i * 2.2, 0, `d${i}-${k}`)); }
    const t = performance.now(); computeGhosts(course(parts, { height: 40 })); expect(performance.now() - t).toBeLessThan(200);
  });
});

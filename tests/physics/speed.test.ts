import { beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, MARBLE_RADIUS } from '../../src/config';
import { localToWorld } from '../../src/model/geometry';
import { initPhysics } from '../../src/physics/rapier';
import { buildWorld } from '../../src/physics/world';
import { course, fixed } from '../helpers/courses';
import { run } from '../helpers/physics';

beforeAll(initPhysics);

describe('rolling speed', () => {
  it('[REQ-RAC-11] a marble rolls one screen width (16u) down a 20° slope within 2 s', () => {
    const a = (20 * Math.PI) / 180; const slope = fixed('rect', 13, 10, 24, 0.2, a, 's');
    const w = buildWorld(course([slope], { width: 30, height: 40, start: null, goal: null }));
    const p0 = localToWorld(slope, { x: -11, y: -0.1 - MARBLE_RADIUS - 0.01 }); w.addMarble(0, p0); run(w, Math.round(2 / FIXED_DT));
    const m = w.marble(0)!; expect((m.x - p0.x) * Math.cos(a) + (m.y - p0.y) * Math.sin(a)).toBeGreaterThanOrEqual(16);
  });
});

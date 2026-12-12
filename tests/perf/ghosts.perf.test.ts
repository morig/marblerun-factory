// Wall-clock check, so it lives in its own Vitest project ("perf", see
// vite.config.ts) that runs after every other test file, one file at a time.
// Run alongside the other files it competes for the CPU and measures 2-4x slower.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Part } from '../../src/model/types';
import { initPhysics } from '../../src/physics/rapier';
import { computeGhosts } from '../../src/sim/ghosts';
import { course, domino, floor } from '../helpers/courses';

beforeAll(initPhysics);

describe('computeGhosts performance', () => {
  it('[REQ-ENV-04] 150 parts are evaluated within 200 ms', () => {
    const parts: Part[] = [];
    for (let i = 0; i < 15; i++) {
      parts.push(floor(5 + i * 2.2, `f${i}`));
      for (let k = 0; k < 9; k++) parts.push(domino(0.5 + k, 5 + i * 2.2, 0, `d${i}-${k}`));
    }
    const c = course(parts, { height: 40 });

    computeGhosts(c); // untimed warm-up: WASM and JIT are warm afterwards
    const times: number[] = [];
    for (let n = 0; n < 3; n++) {
      const t = performance.now();
      computeGhosts(c);
      times.push(performance.now() - t);
    }
    // The fastest of 3 is the cost of the call itself; slower ones include scheduler noise.
    expect(Math.min(...times)).toBeLessThan(200);
  });
});

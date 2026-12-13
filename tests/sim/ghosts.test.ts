import { beforeAll, describe, expect, it } from 'vitest';
import {
  CANNON_PATH,
  CANNON_SPEED,
  CANNON_SPEED_JITTER,
  FIXED_DT,
  GRAVITY,
  MARBLE_OUT_MARGIN,
  MARBLE_RADIUS,
  PHYSICS_SUBSTEPS,
} from '../../src/config';
import { courseBottom } from '../../src/model/course';
import type { Course, Vec2 } from '../../src/model/types';
import { cannonMuzzlePoint } from '../../src/physics/forces';
import { initPhysics } from '../../src/physics/rapier';
import { buildWorld } from '../../src/physics/world';
import { cannonPath, computeGhosts } from '../../src/sim/ghosts';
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
});

describe('cannonPath', () => {
  const SLOW = CANNON_SPEED * (1 - CANNON_SPEED_JITTER);
  const FAST = CANNON_SPEED * (1 + CANNON_SPEED_JITTER);
  const MAX_POINTS = CANNON_PATH.seconds / FIXED_DT / CANNON_PATH.sampleSteps + 1;
  const dirOf = (angle: number): Vec2 => ({ x: Math.cos(angle), y: Math.sin(angle) });

  /** A wide world with nothing in it but the goal, far from every shot below. */
  const open = (parts: Parameters<typeof course>[0] = [], height = 40): Course =>
    course(parts, { width: 160, height, start: null, goal: { x: 150, y: height - 2 } });
  const outY = (world: Course): number => courseBottom(world) + MARBLE_OUT_MARGIN;
  const isOut = (world: Course, p: Vec2): boolean => p.x <= 0 || p.x >= world.width || p.y > outY(world);

  it('[REQ-EDT-09] the cannon path starts at the muzzle exit and leaves along the barrel', () => {
    const n = CANNON_PATH.sampleSteps;
    for (const angle of [0, 0.4, -0.7, Math.PI, -Math.PI / 2]) {
      const part = force('cannon', 80, 10, angle, 'c');
      const { slow, fast } = cannonPath(part, open());
      const muzzle = cannonMuzzlePoint(part);
      const dir = dirOf(angle);
      for (const [path, speed] of [[slow, SLOW], [fast, FAST]] as const) {
        expect(path[0]).toEqual(muzzle);
        // the second point is n steps on: along the barrel, pulled down by gravity that is added to the speed before each move
        // (Rapier makes PHYSICS_SUBSTEPS such moves of FIXED_DT / PHYSICS_SUBSTEPS in every step)
        const h = FIXED_DT / PHYSICS_SUBSTEPS;
        const moves = n * PHYSICS_SUBSTEPS;
        const sag = GRAVITY * h * h * ((moves * (moves + 1)) / 2);
        expect(path[1].x - muzzle.x).toBeCloseTo(dir.x * speed * n * FIXED_DT, 9);
        expect(path[1].y - muzzle.y).toBeCloseTo(dir.y * speed * n * FIXED_DT + sag, 9);
      }
    }
  });

  it('[REQ-EDT-09] the slow and fast edges match a marble fired at the slowest and fastest race speeds', () => {
    // nothing in the way: the cannon is not in the course, it is only handed to cannonPath
    // (Rapier works in 32 bits, so a marble drifts by about 1e-4 over a flight like these; keep the world small)
    const world = open();
    for (const angle of [0, 0.5, -0.6, Math.PI + 0.3, -Math.PI / 2]) {
      const part = force('cannon', 20, 10, angle, 'c');
      const edges = cannonPath(part, world);
      const dir = dirOf(angle);
      for (const [path, speed] of [[edges.slow, SLOW], [edges.fast, FAST]] as const) {
        const physics = buildWorld(world);
        try {
          physics.addMarble(0, cannonMuzzlePoint(part), { x: dir.x * speed, y: dir.y * speed });
          let compared = 0;
          for (let i = 0; i < path.length; i++) {
            if (i > 0) for (let s = 0; s < CANNON_PATH.sampleSteps; s++) physics.step();
            // the last point is where the path stops, between two samples; and a real marble touches a wall before its centre does
            if (isOut(world, path[i]) || path[i].x < 2 * MARBLE_RADIUS || path[i].x > world.width - 2 * MARBLE_RADIUS) break;
            const m = physics.marble(0)!;
            expect(Math.abs(m.x - path[i].x)).toBeLessThan(1e-3);
            expect(Math.abs(m.y - path[i].y)).toBeLessThan(1e-3);
            compared++;
          }
          expect(compared).toBeGreaterThan(10); // a real stretch of the flight, not just the muzzle
        } finally {
          physics.dispose();
        }
      }
    }
  });

  it("[REQ-EDT-09] a level cannon's fast edge lands farther than its slow edge", () => {
    const world = open();
    const { slow, fast } = cannonPath(force('cannon', 20, 10, 0, 'c'), world);
    expect(slow.at(-1)!.y).toBeGreaterThan(outY(world)); // both come down to the fall line
    expect(fast.at(-1)!.y).toBeGreaterThan(outY(world));
    expect(fast.at(-1)!.x).toBeGreaterThan(slow.at(-1)!.x + 0.5);
    for (let i = 1; i < Math.min(slow.length, fast.length); i++) expect(fast[i].x).toBeGreaterThan(slow[i].x); // ahead at every sample
  });

  it('[REQ-EDT-09] the path passes through parts and stops at the walls, the fall line, or after CANNON_PATH.seconds', () => {
    // plates across the line of fire change nothing
    const plain = open();
    const shot = force('cannon', 20, 10, 0, 'c');
    const blocked = open([fixed('rect', 30, 10, 0.4, 8), fixed('rect', 45, 14, 6, 0.4)]);
    expect(courseBottom(blocked)).toBe(courseBottom(plain));
    expect(cannonPath(shot, blocked)).toEqual(cannonPath(shot, plain));

    // into the left wall, into the right wall, down to the fall line: the last point is the first one out
    for (const part of [force('cannon', 4, 10, Math.PI, 'l'), force('cannon', 150, 10, 0, 'r'), force('cannon', 80, 10, Math.PI / 2, 'd')]) {
      const { slow, fast } = cannonPath(part, plain);
      for (const path of [slow, fast]) {
        expect(isOut(plain, path.at(-1)!)).toBe(true);
        expect(path.slice(0, -1).some((p) => isOut(plain, p))).toBe(false);
        expect(path.length).toBeLessThanOrEqual(MAX_POINTS);
      }
    }

    // a deep course, shot straight up: nothing is reached, so the time limit ends the path
    const deep = open([], 1000);
    const up = cannonPath(force('cannon', 80, 400, -Math.PI / 2, 'u'), deep);
    for (const path of [up.slow, up.fast]) {
      expect(path).toHaveLength(MAX_POINTS);
      expect(isOut(deep, path.at(-1)!)).toBe(false);
    }
  });
});

import { beforeAll, describe, expect, it } from 'vitest';
import {
  CANNON_CHARGE_SECONDS, CANNON_COOLDOWN, CANNON_EXIT_GAP, CANNON_INTAKE_MARGIN, CANNON_SPEED, CANNON_SPEED_JITTER,
  CANNON_SPEED_STEP, FIXED_DT, GRAVITY, MARBLE_RADIUS, SPRING_COOLDOWN, SPRING_SPEED,
} from '../../src/config';
import { localToWorld, worldToLocal } from '../../src/model/geometry';
import type { ForcePart } from '../../src/model/types';
import { getRapier, initPhysics } from '../../src/physics/rapier';
import {
  cannonIntakeCenter, cannonMuzzlePoint, cannonShotSpeed, ForceSystem, forceSensorBox, springNormal,
} from '../../src/physics/forces';
import { buildWorld, type PhysicsWorld } from '../../src/physics/world';
import { mulberry32 } from '../../src/sim/rng';
import { course, fixed, floor, force, free } from '../helpers/courses';
import { run } from '../helpers/physics';

beforeAll(initPhysics);

/** The 0.5 s charge and the 0.25 s refusal after a shot, in physics steps. */
const CHARGE_STEPS = Math.round(CANNON_CHARGE_SECONDS / FIXED_DT);
const COOLDOWN_STEPS = Math.round(CANNON_COOLDOWN / FIXED_DT);
const RAD = MARBLE_RADIUS;

/** A marble centre touching the given face of a cannon tube: top (-y), bottom (+y), back (-x) or front (+x, the muzzle end). */
function touching(c: ForcePart, face: 'top' | 'bottom' | 'back' | 'front', gap = 0): { x: number; y: number } {
  const d = RAD + gap;
  const at = {
    top: { x: 0, y: -c.h / 2 - d }, bottom: { x: 0, y: c.h / 2 + d }, back: { x: -c.w / 2 - d, y: 0 }, front: { x: c.w / 2 + d, y: 0 },
  }[face];
  return localToWorld(c, at);
}

/**
 * Steps until the marble (by index) or free part (by id) is held and returns the number of the step it was taken in (1-based), or -1.
 * The intersection pairs a step reads come from the step before, so a body placed next to the tube is taken in at the 2nd step at the latest.
 */
function stepsUntilHeld(w: PhysicsWorld, who: number | string, limit = 2): number {
  for (let i = 1; i <= limit; i++) {
    w.step();
    if (typeof who === 'number' ? w.held().marbles.has(who) : w.held().parts.has(who)) return i;
  }
  return -1;
}

describe('force parts', () => {
  it('[REQ-PRT-05] force parts are fixed bodies', () => {
    const w = buildWorld(course([force('spring', 2, 10, 0, 's'), force('cannon', 4, 10, 0, 'c'), force('fan', 6, 10, 0, 'f')]));
    expect(['s', 'c', 'f'].map(id => w.bodyType(id))).toEqual(['fixed', 'fixed', 'fixed']);
  });
  it('[REQ-PRT-06] a spring launches a marble along its normal', () => {
    const w = buildWorld(course([force('spring', 4.5, 10, 0, 's')])); w.addMarble(0, { x: 4.5, y: 8.5 });
    let minVy = 0, launched = false;
    for (let i = 0; i < 120; i++) { const e = w.step(); launched ||= e.launches.some(l => l.kind === 'spring'); minVy = Math.min(minVy, w.marble(0)!.vy); }
    expect(launched).toBe(true); expect(minVy).toBeLessThanOrEqual(-SPRING_SPEED * 0.9);
  });
  it('[REQ-PRT-06] a spring rotated 90° launches sideways', () => {
    const w = buildWorld(course([force('spring', 2, 10, Math.PI / 2, 's')])); w.addMarble(0, { x: 3, y: 10 }, { x: -5, y: 0 });
    let maxVx = -Infinity; for (let i = 0; i < 60; i++) { w.step(); maxVx = Math.max(maxVx, w.marble(0)!.vx); }
    expect(maxVx).toBeGreaterThanOrEqual(SPRING_SPEED * 0.9);
  });
  it('[REQ-PRT-07] a cannon fires a marble it has taken in out of its muzzle, following its rotation', () => {
    for (const [angle, axis, sign] of [[0, 'vx', 1], [-Math.PI / 2, 'vy', -1]] as const) {
      const c = force('cannon', 4, 10, angle, 'c'); const w = buildWorld(course([c]));
      w.addMarble(0, touching(c, 'top'));
      expect(stepsUntilHeld(w, 0)).toBeGreaterThan(0);
      let best = 0, launched = false;
      for (let i = 0; i < CHARGE_STEPS + 30; i++) { const e = w.step(); launched ||= e.launches.some(l => l.kind === 'cannon'); best = Math.max(best, sign * w.marble(0)![axis]); }
      expect(launched).toBe(true); expect(best).toBeGreaterThanOrEqual(CANNON_SPEED * 0.9);
    }
  });
  /** Feeds marbles one at a time into a cannon at (4, 10) and returns each shot's launch speed and angle (gravity of the launch step taken out). */
  function cannonShots(rng: (() => number) | undefined, n: number): { speed: number; angle: number }[] {
    const c = force('cannon', 4, 10, 0, 'c'); const w = buildWorld(course([c], { width: 200 }), rng ? { rng } : undefined);
    const shots: { speed: number; angle: number }[] = [];
    for (let m = 0; m < n; m++) {
      w.addMarble(m, touching(c, 'top'));
      for (let i = 0; i < CHARGE_STEPS + 30; i++) {
        if (!w.step().launches.some(l => l.kind === 'cannon')) continue;
        const v = w.marble(m)!; const vy = v.vy - GRAVITY * FIXED_DT;
        shots.push({ speed: Math.hypot(v.vx, vy), angle: Math.atan2(vy, v.vx) }); break;
      }
    }
    return shots;
  }
  it('[REQ-PRT-07] a shot speed is CANNON_SPEED changed by -3% to +3% in 0.1% steps, all 61 steps equally likely', () => {
    expect(CANNON_SPEED_JITTER).toBe(0.03);
    expect(CANNON_SPEED_STEP).toBe(0.001);
    const steps = (rng: () => number) => Math.round((cannonShotSpeed(rng) / CANNON_SPEED - 1) / CANNON_SPEED_STEP);
    expect(steps(() => 0)).toBe(-30);
    expect(steps(() => 0.999999)).toBe(30);
    expect(steps(() => 0.5)).toBe(0);
    const seen = new Map<number, number>(); const rng = mulberry32(11);
    for (let i = 0; i < 61_000; i++) {
      const speed = cannonShotSpeed(rng); const k = (speed / CANNON_SPEED - 1) / CANNON_SPEED_STEP;
      expect(Math.abs(k - Math.round(k))).toBeLessThan(1e-6); // a whole number of 0.1% steps
      seen.set(Math.round(k), (seen.get(Math.round(k)) ?? 0) + 1);
    }
    expect([...seen.keys()].sort((a, b) => a - b)).toEqual(Array.from({ length: 61 }, (_, i) => i - 30));
    for (const n of seen.values()) expect(Math.abs(n - 1000)).toBeLessThan(150); // about 1000 each
    expect(cannonShotSpeed()).toBe(CANNON_SPEED); // no rng: no change
  });
  it('[REQ-PRT-07] in a race (with its rng) cannon shots differ in speed but all leave straight along the muzzle', () => {
    const shots = cannonShots(mulberry32(7), 6);
    expect(shots).toHaveLength(6);
    for (const s of shots) {
      expect(Math.abs(s.speed / CANNON_SPEED - 1)).toBeLessThanOrEqual(CANNON_SPEED_JITTER + 0.002);
      expect(Math.abs(s.angle)).toBeLessThan(1e-6);
    }
    expect(new Set(shots.map(s => s.speed.toFixed(4))).size).toBeGreaterThan(1);
    expect(cannonShots(mulberry32(7), 6)).toEqual(shots); // the same seed repeats the same shots
  });
  it('[REQ-PRT-07] without an rng every shot is the same: straight out of the muzzle at CANNON_SPEED', () => {
    const shots = cannonShots(undefined, 3);
    expect(shots).toHaveLength(3);
    for (const s of shots) { expect(s.speed).toBeCloseTo(shots[0].speed, 9); expect(Math.abs(s.angle)).toBeLessThan(1e-6); }
    expect(Math.abs(shots[0].speed / CANNON_SPEED - 1)).toBeLessThan(0.01);
  });
  it('[REQ-PRT-08] a fan pushes marbles inside its range only', () => {
    const w = buildWorld(course([floor(10), force('fan', 0.6, 9.4, 0, 'f')]));
    w.addMarble(0, { x: 2, y: 9.68 }); w.addMarble(1, { x: 6.5, y: 9.68 }); run(w, 60);
    expect(w.marble(0)!.x - 2).toBeGreaterThan(0.3); expect(Math.abs(w.marble(1)!.x - 6.5)).toBeLessThan(0.05);
  });
  it('[REQ-PHY-02][REQ-PRT-08] a fan also pushes free parts', () => {
    const w = buildWorld(course([floor(10), force('fan', 0.6, 9.4, 0, 'f'), free('circle', 2, 9.7, 0.4, 0.4, 0, [], 'b')])); run(w, 60);
    expect(w.partPoses().get('b')!.x - 2).toBeGreaterThan(0.2);
  });
  it('[REQ-PHY-02] without force parts a resting marble stays at rest', () => {
    const w = buildWorld(course([floor(10)])); w.addMarble(0, { x: 4.5, y: 9.68 }); run(w, 120);
    expect(Math.abs(w.marble(0)!.vx)).toBeLessThan(0.01);
  });
});

describe('force part geometry (DES-06)', () => {
  it('[REQ-PRT-06][REQ-PRT-07][REQ-PRT-08] sensor boxes sit where the design puts them', () => {
    const near = (a: { x: number; y: number; hx: number; hy: number }, b: typeof a) => {
      for (const k of ['x', 'y', 'hx', 'hy'] as const) expect(a[k]).toBeCloseTo(b[k], 9);
    };
    // ばね: ローカル −y の面に、厚さ 0.15、幅いっぱい
    near(forceSensorBox(force('spring', 0, 0, 0)), { x: 0, y: -0.25 - 0.075, hx: 0.4, hy: 0.075 });
    // 大砲: 筒全体を CANNON_INTAKE_MARGIN だけ外へ広げた箱（ローカル中心 (0, 0)）
    near(forceSensorBox(force('cannon', 0, 0, 0)), { x: 0, y: 0, hx: 0.6 + CANNON_INTAKE_MARGIN, hy: 0.25 + CANNON_INTAKE_MARGIN });
    // 扇風機: 前面（x = w/2）から 4u、幅 h
    near(forceSensorBox(force('fan', 0, 0, 0)), { x: 0.3 + 2, y: 0, hx: 2, hy: 0.5 });
  });
  it('[REQ-PRT-06][REQ-PRT-07] normal, intake and muzzle follow the part rotation', () => {
    const close = (p: { x: number; y: number }, x: number, y: number) => {
      expect(p.x).toBeCloseTo(x, 9); expect(p.y).toBeCloseTo(y, 9);
    };
    close(springNormal(force('spring', 4, 10, 0)), 0, -1);
    close(springNormal(force('spring', 4, 10, Math.PI / 2)), 1, 0);
    close(cannonIntakeCenter(force('cannon', 4, 10, 0)), 4, 10);
    close(cannonMuzzlePoint(force('cannon', 4, 10, 0)), 4.9, 10);
    close(cannonIntakeCenter(force('cannon', 4, 10, Math.PI / 2)), 4, 10);
    close(cannonMuzzlePoint(force('cannon', 4, 10, Math.PI / 2)), 4, 10.9);
  });
});

describe('the cannon intake box (DES-06)', () => {
  it('[REQ-PRT-07] the cannon intake box wraps the whole tube, and the muzzle exit lies outside it', () => {
    const c = force('cannon', 0, 0, 0); // 1.2 × 0.5
    expect(CANNON_INTAKE_MARGIN).toBe(0.25);
    expect(CANNON_INTAKE_MARGIN).toBeGreaterThan(MARBLE_RADIUS); // a marble touching the tube has its centre inside the box
    expect(CANNON_INTAKE_MARGIN).toBeLessThan(CANNON_EXIT_GAP);
    expect(forceSensorBox(c)).toEqual({ x: 0, y: 0, hx: 0.6 + CANNON_INTAKE_MARGIN, hy: 0.25 + CANNON_INTAKE_MARGIN });
    expect(c.w / 2 + CANNON_EXIT_GAP).toBeGreaterThan(forceSensorBox(c).hx);
    // the exit is outside the box whatever the size and rotation
    const small = { ...force('cannon', 4, 10, 0.7, 'c'), w: 0.4, h: 0.2 } satisfies ForcePart;
    const exit = cannonMuzzlePoint(small); const box = forceSensorBox(small);
    expect(Math.abs(worldToLocal(small, exit).x - box.x)).toBeGreaterThan(box.hx);
  });
});

describe('springs', () => {
  it('[REQ-PRT-06] a spring replaces the speed along its normal and keeps the sideways speed', () => {
    const w = buildWorld(course([force('spring', 4.5, 10, 0, 's')])); w.addMarble(0, { x: 4.2, y: 8.5 }, { x: 1, y: 0 });
    let launchedAt = -1;
    for (let i = 0; i < 90 && launchedAt < 0; i++) if (w.step().launches.length > 0) launchedAt = i;
    expect(launchedAt).toBeGreaterThanOrEqual(0);
    // 落ちてきた速さ（下向き）は捨てられ、ちょうど SPRING_SPEED で上へ。横の 1 はそのまま。
    expect(w.marble(0)!.vy).toBeCloseTo(-SPRING_SPEED, 3); expect(w.marble(0)!.vx).toBeCloseTo(1, 3);
  });
  it('[REQ-PHY-02][REQ-PRT-06] a spring also launches a free part', () => {
    const w = buildWorld(course([force('spring', 4.5, 10, 0, 's'), free('circle', 4.5, 8.5, 0.4, 0.4, 0, [], 'b')]));
    let launched = false, minY = Infinity;
    for (let i = 0; i < 90; i++) { const e = w.step(); launched ||= e.launches.some(l => l.partId === 's'); minY = Math.min(minY, w.partPoses().get('b')!.y); }
    expect(launched).toBe(true); expect(minY).toBeLessThan(7);
  });
  it('[REQ-RAC-10] spring and fan sensors never produce hits', () => {
    const w = buildWorld(course([force('spring', 4.5, 10, 0, 's'), force('fan', 1, 5, 0, 'f')]));
    // 落とす高さは 8.5 から 8.9 に。重力が 25 から 40 になったので、同じ速さでばねに着くよう落差を 25/40 倍にした。
    w.addMarble(0, { x: 4.5, y: 8.9 }); w.addMarble(1, { x: 3, y: 4 });
    const ev = run(w, 50);
    expect(ev.launches.some(l => l.kind === 'spring')).toBe(true); expect(w.marble(1)!.vx).toBeGreaterThan(1);
    expect(ev.hits).toEqual([]);
  });
});

describe('cannons', () => {
  const faces = ['top', 'bottom', 'back', 'front'] as const;

  it('[REQ-PRT-07] a marble touching the top, bottom, back or front of the tube is taken in and parked at its centre', () => {
    for (const angle of [0, Math.PI / 3]) {
      for (const face of faces) {
        const c = force('cannon', 4, 10, angle, 'c'); const w = buildWorld(course([c]));
        w.addMarble(0, touching(c, face));
        expect(stepsUntilHeld(w, 0), `${face} at ${angle}`).toBeGreaterThan(0);
        for (let i = 0; i < 10; i++) {
          const m = w.marble(0)!;
          expect([m.x, m.y, m.vx, m.vy].map(n => +n.toFixed(6))).toEqual([4, 10, 0, 0]); // the middle of the tube, not moving, no gravity
          w.step();
        }
        expect(w.held().marbles).toEqual(new Set([0]));
      }
    }
  });
  it('[REQ-PRT-07] a marble farther than the margin is not taken in', () => {
    for (const face of ['bottom', 'back'] as const) {
      const c = force('cannon', 4, 10, 0, 'c'); const w = buildWorld(course([c]));
      w.addMarble(0, touching(c, face, 0.3)); // its edge is 0.3 from the tube, past the 0.25 margin; gravity pulls it further away
      const ev = run(w, CHARGE_STEPS + 30);
      expect(w.held().marbles.size).toBe(0);
      expect(ev.launches).toEqual([]);
    }
  });
  it('[REQ-PRT-07] touching the sensor is not enough: the centre has to be inside the intake box', () => {
    const c = force('cannon', 4, 10, 0, 'c');
    // A thin plate 0.4 under the tube holds the marble where its edge overlaps the box (to y 10.5) but its centre (10.65) does not.
    const w = buildWorld(course([c, fixed('rect', 4, 10.895, 1, 0.05)]));
    w.addMarble(0, { x: 4, y: 10.55 });
    const ev = run(w, CHARGE_STEPS + 60);
    expect(w.marble(0)!.y).toBeCloseTo(10.87 - RAD, 1);
    expect(w.held().marbles.size).toBe(0);
    expect(ev.launches).toEqual([]);
  });
  it('[REQ-PRT-07] a taken-in marble fires exactly CANNON_CHARGE_SECONDS later from the muzzle at the shot speed', () => {
    expect(CHARGE_STEPS).toBe(60);
    const c = force('cannon', 4, 10, 0, 'c'); const w = buildWorld(course([c]));
    w.addMarble(0, touching(c, 'top'));
    expect(stepsUntilHeld(w, 0)).toBeGreaterThan(0); // taken in during this step: step 0 of the charge
    for (let i = 1; i < CHARGE_STEPS; i++) {
      expect(w.step().launches, `step ${i}`).toEqual([]);
      expect(w.held().marbles.has(0)).toBe(true);
    }
    expect(w.step().launches).toEqual([{ partId: 'c', kind: 'cannon' }]); // the 60th step
    expect(w.held().marbles.size).toBe(0);
    const m = w.marble(0)!; const muzzle = cannonMuzzlePoint(c);
    // one step has run since it left the muzzle: it moved CANNON_SPEED × FIXED_DT along the barrel and gravity has only just begun to pull
    expect(m.x).toBeCloseTo(muzzle.x + CANNON_SPEED * FIXED_DT, 3);
    expect(m.y).toBeGreaterThanOrEqual(muzzle.y); expect(m.y).toBeLessThanOrEqual(muzzle.y + GRAVITY * FIXED_DT * FIXED_DT);
    expect(m.vx).toBeCloseTo(CANNON_SPEED, 3); expect(m.vy).toBeCloseTo(GRAVITY * FIXED_DT, 3);
  });
  it('[REQ-PRT-07] a marble just fired is not taken back in until CANNON_COOLDOWN has passed', () => {
    // The cannon points up under a low ceiling: the shot bounces straight back onto the muzzle end of the tube, inside the intake box.
    const c = force('cannon', 4, 10, -Math.PI / 2, 'c'); const w = buildWorld(course([c, fixed('rect', 4, 8.2, 3, 0.2)]));
    w.addMarble(0, touching(c, 'front'));
    expect(stepsUntilHeld(w, 0)).toBeGreaterThan(0);
    for (let i = 1; i < CHARGE_STEPS; i++) w.step();
    expect(w.step().launches).toHaveLength(1); // fired: the cool-down starts here
    let backInBox = false;
    for (let i = 1; i < COOLDOWN_STEPS; i++) {
      w.step();
      backInBox ||= w.marble(0)!.y >= 10 - 0.6 - CANNON_INTAKE_MARGIN; // its centre is over the muzzle end, inside the box
      expect(w.held().marbles.size, `step ${i} after the shot`).toBe(0);
    }
    expect(backInBox).toBe(true); // it did come back; only the cool-down kept it out
    expect(stepsUntilHeld(w, 0, 5)).toBeGreaterThan(0); // and once the cool-down is over it is taken in again
  });
  it('[REQ-PRT-07] marbles taken in at different steps fire in that order, each a full charge after its own intake', () => {
    const c = force('cannon', 4, 10, 0, 'c'); const w = buildWorld(course([c]));
    const addAt = new Map([[1, 0], [6, 1], [13, 2]]); // step number → marble to place on the tube
    const spots = [{ x: 3.5, y: 10 - 0.25 - RAD }, { x: 4, y: 10 - 0.25 - RAD }, { x: 4.5, y: 10 - 0.25 - RAD }];
    const taken = new Map<number, number>(); const fired: { marble: number; step: number }[] = [];
    let before = new Set<number>();
    for (let step = 1; step <= 13 + 2 + CHARGE_STEPS + 5; step++) {
      const m = addAt.get(step); if (m !== undefined) w.addMarble(m, spots[m]);
      const ev = w.step();
      const now = w.held().marbles;
      for (const i of now) if (!before.has(i)) taken.set(i, step);
      const left = [...before].filter(i => !now.has(i));
      for (const i of left) fired.push({ marble: i, step });
      expect(ev.launches).toHaveLength(left.length);
      before = new Set(now);
    }
    expect([...taken.keys()]).toEqual([0, 1, 2]);
    expect(fired.map(f => f.marble)).toEqual([0, 1, 2]);
    for (const f of fired) expect(f.step - taken.get(f.marble)!).toBe(CHARGE_STEPS);
    expect(new Set([...taken.values()]).size).toBe(3); // really three different steps
  });
  it('[REQ-PRT-07] marbles taken in at the same step are also fired at the same step', () => {
    const c = force('cannon', 4, 10, 0, 'c'); const w = buildWorld(course([c]));
    w.addMarble(0, touching(c, 'top')); w.addMarble(1, touching(c, 'bottom'));
    run(w, 2);
    expect(w.held().marbles).toEqual(new Set([0, 1]));
    expect(run(w, CHARGE_STEPS - 1).launches).toEqual([]);
    expect(w.step().launches).toHaveLength(2);
  });
  it('[REQ-PRT-07] held() reports each cannon\'s charge progress, from the oldest marble it holds', () => {
    const a = force('cannon', 4, 10, 0, 'a'); const b = force('cannon', 12, 10, 0, 'b'); const w = buildWorld(course([a, b], { width: 20 }));
    expect(w.held()).toEqual({ cannons: new Map(), marbles: new Set(), parts: new Set() });
    w.addMarble(0, touching(a, 'top'));
    expect(stepsUntilHeld(w, 0)).toBeGreaterThan(0);
    expect(w.held().cannons.get('a')).toBe(0);
    run(w, CHARGE_STEPS / 2);
    expect(w.held().cannons.get('a')).toBeCloseTo(0.5, 9);
    expect(w.held().cannons.has('b')).toBe(false);
    // a second marble joins later: the cannon still reports the older one
    w.addMarble(1, touching(a, 'bottom')); w.addMarble(2, touching(b, 'top'));
    run(w, 2);
    expect(w.held().marbles).toEqual(new Set([0, 1, 2]));
    expect(w.held().cannons.get('a')).toBeCloseTo((CHARGE_STEPS / 2 + 2) / CHARGE_STEPS, 9);
    expect(w.held().cannons.get('b')).toBeLessThan(w.held().cannons.get('a')!);
    run(w, CHARGE_STEPS); // everything has been fired by now
    expect(w.held()).toEqual({ cannons: new Map(), marbles: new Set(), parts: new Set() });
  });
  it('[REQ-PRT-07] a cannon takes in a free part and fires it, unless its circumradius is over the limit', () => {
    const c = force('cannon', 4, 10, 0, 'c');
    // A 0.4 circle lying on the tube is taken in, hidden for the charge, and fired past the muzzle.
    const small = buildWorld(course([c, free('circle', 4, 10 - 0.25 - 0.2, 0.4, 0.4, 0, [], 'small')]));
    expect(stepsUntilHeld(small, 'small')).toBeGreaterThan(0);
    expect(small.held().parts).toEqual(new Set(['small']));
    expect(small.held().marbles.size).toBe(0);
    expect(small.partPoses().get('small')).toMatchObject({ x: 4, y: 10 });
    expect(run(small, CHARGE_STEPS - 1).launches).toEqual([]);
    expect(run(small, 1).launches).toHaveLength(1);
    expect(small.held().parts.size).toBe(0);
    run(small, 30);
    expect(small.partPoses().get('small')!.x).toBeGreaterThan(5.5);

    // Plates on the tube have their centre inside the box either way; only the circumradius (0.6u) tells them apart.
    const plate = (w: number) => buildWorld(course([c, free('rect', 4, 10 - 0.25 - 0.05 - 0.01, w, 0.1, 0, [], 'plate')]));
    const ok = plate(1); run(ok, 4); expect(ok.held().parts).toEqual(new Set(['plate'])); // circumradius 0.50
    const wide = plate(1.2); const ev = run(wide, CHARGE_STEPS + 60); // circumradius 0.602
    expect(wide.held().parts.size).toBe(0); expect(ev.launches).toEqual([]);
    expect(wide.partPoses().get('plate')!.x).toBeCloseTo(4, 1);
  });
});

describe('cannons and nailed parts', () => {
  it('[REQ-PRT-07][REQ-PRT-04] a cannon never takes in a nailed part: it stays at its nail, with no launch', () => {
    const c = force('cannon', 4, 10, 0, 'c'); const at = { x: 4, y: 10 - 0.25 - 0.2 }; // the circle lies on the tube
    // 対照: くぎのない同じ円は取り込まれて撃たれる。
    const loose = buildWorld(course([c, free('circle', at.x, at.y, 0.4, 0.4, 0, [], 'p')]));
    expect(run(loose, CHARGE_STEPS + 5).launches.some(l => l.kind === 'cannon')).toBe(true);

    const nailed = buildWorld(course([c, free('circle', at.x, at.y, 0.4, 0.4, 0, [{ x: 0, y: 0 }], 'p')]));
    const ev = run(nailed, CHARGE_STEPS + 30);
    const pose = nailed.partPoses().get('p')!;
    expect(ev.launches).toEqual([]);
    expect(nailed.held().parts.size).toBe(0);
    expect(Math.hypot(pose.x - at.x, pose.y - at.y)).toBeLessThan(0.05);
  });
});

describe('fans', () => {
  it('[REQ-PRT-08] the push is weaker farther from the fan', () => {
    const w = buildWorld(course([floor(10), force('fan', 0.6, 9.4, 0, 'f')]));
    w.addMarble(0, { x: 1.4, y: 9.68 }); w.addMarble(1, { x: 3.9, y: 9.68 }); run(w, 60);
    const near = w.marble(0)!.x - 1.4, far = w.marble(1)!.x - 3.9;
    expect(far).toBeGreaterThan(0.05); expect(near).toBeGreaterThan(far * 2);
  });
  it('[REQ-PRT-08] a fan does not blow backwards', () => {
    const w = buildWorld(course([floor(10), force('fan', 4, 9.4, 0, 'f')]));
    w.addMarble(0, { x: 2.5, y: 9.68 }); run(w, 60);
    expect(Math.abs(w.marble(0)!.x - 2.5)).toBeLessThan(0.05);
  });
  it('[REQ-PRT-08] a rotated fan blows along its own +x', () => {
    // 角度 -90° の +x は真上。前面（y 9.3）のすぐ上のマーブルは、重力に勝って浮く。
    const w = buildWorld(course([force('fan', 4.5, 9.6, -Math.PI / 2, 'f')])); w.addMarble(0, { x: 4.5, y: 9 });
    run(w, 20);
    expect(w.marble(0)!.y).toBeLessThan(9); expect(w.marble(0)!.vy).toBeLessThan(0);
  });
});

describe('cooldowns and cleanup', () => {
  /** Rapier だけで組む最小の舞台。ForceSystem を直接動かす（重力なし）。 */
  function stage(part: ForcePart) {
    const R = getRapier();
    const world = new R.World({ x: 0, y: 0 }); world.timestep = FIXED_DT;
    const forces = new ForceSystem(world);
    const host = world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(part.x, part.y).setRotation(part.angle));
    const box = forceSensorBox(part);
    const sensor = world.createCollider(R.ColliderDesc.cuboid(box.hx, box.hy).setTranslation(box.x, box.y).setSensor(true), host);
    forces.addSensor(part, sensor);
    const ball = world.createRigidBody(R.RigidBodyDesc.dynamic());
    world.createCollider(R.ColliderDesc.ball(0.22).setDensity(1), ball);
    return { world, forces, ball };
  }

  it('[REQ-PRT-06] a spring ignores the same body for SPRING_COOLDOWN of simulated time, then works again', () => {
    const { forces, ball } = stage(force('spring', 4.5, 10, 0, 's'));
    const enter = () => { forces.onSensorEnter('s', 'spring', ball); return forces.takeLaunches().length; };
    expect(enter()).toBe(1); expect(enter()).toBe(0);
    const steps = Math.round(SPRING_COOLDOWN / FIXED_DT);
    for (let i = 1; i < steps; i++) { forces.beforeStep(); expect(enter()).toBe(0); }
    forces.beforeStep(); expect(enter()).toBe(1);
  });
  it('[REQ-PRT-07] a cannon takes the same body in again only CANNON_COOLDOWN after it fired it', () => {
    const c = force('cannon', 4, 10, 0, 'c');
    const { world, forces, ball } = stage(c);
    const centre = cannonIntakeCenter(c);
    const taken: number[] = []; const fired: number[] = [];
    for (let call = 1; call <= 200; call++) {
      // the body is put back in the middle of the tube every step (unless the cannon holds it)
      if (forces.held().length === 0) { ball.setTranslation(centre, true); ball.setLinvel({ x: 0, y: 0 }, true); }
      world.step(); // 入口との交差を更新する
      forces.beforeStep();
      if (forces.held().length > 0 && taken.length === fired.length) taken.push(call);
      if (forces.takeLaunches().length > 0) fired.push(call);
    }
    expect(fired.length).toBeGreaterThanOrEqual(2);
    expect(taken[0]).toBe(1);
    for (let i = 0; i < fired.length; i++) expect(fired[i] - taken[i]).toBe(CHARGE_STEPS); // a full charge after each intake
    // the cool-down counts from the shot, not from the intake
    for (let i = 1; i < fired.length; i++) expect(taken[i] - fired[i - 1]).toBe(COOLDOWN_STEPS);
    expect(COOLDOWN_STEPS * FIXED_DT).toBeCloseTo(CANNON_COOLDOWN, 6);
  });
  it('[REQ-PRT-07] ForceSystem.held() lists each held body in the order taken in, with its charge progress', () => {
    const c = force('cannon', 4, 10, 0, 'c');
    const { world, forces, ball } = stage(c);
    const rapier = getRapier();
    const other = world.createRigidBody(rapier.RigidBodyDesc.dynamic());
    world.createCollider(rapier.ColliderDesc.ball(0.22).setDensity(1), other);
    const centre = cannonIntakeCenter(c);
    const tick = () => { world.step(); forces.beforeStep(); };
    const progress = () => forces.held().map(h => +h.progress.toFixed(6));
    expect(forces.held()).toEqual([]);
    ball.setTranslation(centre, true); tick(); // step 1: `ball` is taken in
    expect(forces.held()).toEqual([{ handle: ball.handle, cannonId: 'c', progress: 0 }]);
    for (let i = 2; i < 12; i++) tick();
    other.setTranslation(centre, true); tick(); // step 12: `other` is taken in 11 steps after
    expect(forces.held().map(h => h.handle)).toEqual([ball.handle, other.handle]);
    expect(progress()).toEqual([+(11 / CHARGE_STEPS).toFixed(6), 0]);
    for (let i = 13; i <= 31; i++) tick(); // step 31: `ball` has charged 30 steps, `other` 19
    expect(progress()).toEqual([0.5, +(19 / CHARGE_STEPS).toFixed(6)]);
    for (let i = 32; i < 1 + CHARGE_STEPS; i++) tick();
    expect(forces.takeLaunches()).toEqual([]);
    tick(); // step 61: `ball` is fired, `other` goes on charging
    expect(forces.takeLaunches()).toHaveLength(1);
    expect(forces.held().map(h => h.handle)).toEqual([other.handle]);
  });
  it('[REQ-PRT-06] forgetting a body clears its cooldowns', () => {
    const { forces, ball } = stage(force('spring', 4.5, 10, 0, 's'));
    forces.onSensorEnter('s', 'spring', ball); expect(forces.takeLaunches()).toHaveLength(1);
    forces.forget(ball); forces.onSensorEnter('s', 'spring', ball); expect(forces.takeLaunches()).toHaveLength(1);
  });
  it('[REQ-PHY-02] removing a marble that sits in a cannon, even a held one, or in a fan range leaves nothing stale', () => {
    const cannon = force('cannon', 4, 14, 0, 'c');
    const w = buildWorld(course([floor(10), force('fan', 0.6, 9.4, 0, 'f'), cannon]));
    w.addMarble(0, touching(cannon, 'top')); w.addMarble(1, { x: 2, y: 9.68 });
    expect(stepsUntilHeld(w, 0)).toBeGreaterThan(0);
    w.removeMarble(0); w.removeMarble(1);
    expect(w.held()).toEqual({ cannons: new Map(), marbles: new Set(), parts: new Set() }); // the charge went with the marble
    let events: ReturnType<typeof run> | undefined;
    expect(() => { events = run(w, CHARGE_STEPS + 10); }).not.toThrow();
    expect(events!.launches).toEqual([]);
    w.addMarble(0, touching(cannon, 'top')); expect(run(w, CHARGE_STEPS + 5).launches.some(l => l.kind === 'cannon')).toBe(true);
  });
});

import { beforeAll, describe, expect, it } from 'vitest';
import {
  CANNON_COOLDOWN, CANNON_SPEED, CANNON_SPEED_JITTER, CANNON_SPEED_STEP, FIXED_DT, GRAVITY, SPRING_COOLDOWN, SPRING_SPEED,
} from '../../src/config';
import type { ForcePart } from '../../src/model/types';
import { getRapier, initPhysics } from '../../src/physics/rapier';
import {
  cannonIntakeCenter, cannonMuzzlePoint, cannonShotSpeed, ForceSystem, forceSensorBox, springNormal,
} from '../../src/physics/forces';
import { buildWorld } from '../../src/physics/world';
import { mulberry32 } from '../../src/sim/rng';
import { course, fixed, floor, force, free } from '../helpers/courses';
import { run } from '../helpers/physics';

beforeAll(initPhysics);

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
  it('[REQ-PRT-07] a cannon fires an entering marble out of its muzzle, following its rotation', () => {
    for (const [angle, axis, sign] of [[0, 'vx', 1], [-Math.PI / 2, 'vy', -1]] as const) {
      const c = force('cannon', 4, 10, angle, 'c'); const w = buildWorld(course([c]));
      const intake = cannonIntakeCenter(c); w.addMarble(0, { x: intake.x, y: intake.y - 0.6 });
      let best = 0, launched = false;
      for (let i = 0; i < 90; i++) { const e = w.step(); launched ||= e.launches.some(l => l.kind === 'cannon'); best = Math.max(best, sign * w.marble(0)![axis]); }
      expect(launched).toBe(true); expect(best).toBeGreaterThanOrEqual(CANNON_SPEED * 0.9);
    }
  });
  /** Feeds marbles one at a time into a cannon at (4, 10) and returns each shot's launch speed and angle (gravity of the launch step taken out). */
  function cannonShots(rng: (() => number) | undefined, n: number): { speed: number; angle: number }[] {
    const c = force('cannon', 4, 10, 0, 'c'); const w = buildWorld(course([c], { width: 200 }), rng ? { rng } : undefined);
    const intake = cannonIntakeCenter(c); const shots: { speed: number; angle: number }[] = [];
    for (let m = 0; m < n; m++) {
      w.addMarble(m, { x: intake.x, y: intake.y - 0.6 });
      for (let i = 0; i < 90; i++) {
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
    // 大砲: 後端の真上に h×h の入口（ローカル中心 (−w/2 + h/2, −h)）
    near(forceSensorBox(force('cannon', 0, 0, 0)), { x: -0.6 + 0.25, y: -0.5, hx: 0.25, hy: 0.25 });
    // 扇風機: 前面（x = w/2）から 4u、幅 h
    near(forceSensorBox(force('fan', 0, 0, 0)), { x: 0.3 + 2, y: 0, hx: 2, hy: 0.5 });
  });
  it('[REQ-PRT-06][REQ-PRT-07] normal, intake and muzzle follow the part rotation', () => {
    const close = (p: { x: number; y: number }, x: number, y: number) => {
      expect(p.x).toBeCloseTo(x, 9); expect(p.y).toBeCloseTo(y, 9);
    };
    close(springNormal(force('spring', 4, 10, 0)), 0, -1);
    close(springNormal(force('spring', 4, 10, Math.PI / 2)), 1, 0);
    close(cannonIntakeCenter(force('cannon', 4, 10, 0)), 3.65, 9.5);
    close(cannonMuzzlePoint(force('cannon', 4, 10, 0)), 4.9, 10);
    close(cannonIntakeCenter(force('cannon', 4, 10, Math.PI / 2)), 4.5, 9.65);
    close(cannonMuzzlePoint(force('cannon', 4, 10, Math.PI / 2)), 4, 10.9);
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
  it('[REQ-PRT-07] touching the intake is not enough: the center has to be inside it', () => {
    const c = force('cannon', 4, 10, 0, 'c');
    // 入口（世界で x 3.4..3.9, y 9.25..9.75）の中に薄い板を置く。マーブルは板の上に載るので、入口に触れるが中心は入らない。
    const w = buildWorld(course([c, fixed('rect', 3.65, 9.425, 0.5, 0.05)]));
    w.addMarble(0, { x: 3.65, y: 8.6 });
    const ev = run(w, 120);
    expect(w.marble(0)!.y).toBeCloseTo(9.4 - 0.22, 1);
    expect(ev.launches).toEqual([]);
  });
  it('[REQ-PRT-07] a cannon fires a free part, unless its circumradius is over the limit', () => {
    const big = { ...force('cannon', 4, 10, 0, 'c'), h: 1.6 } satisfies ForcePart; // 入口が大きいので、円の中心が入口に入る
    const intake = cannonIntakeCenter(big);
    const small = buildWorld(course([big, free('circle', intake.x, intake.y, 1, 1, 0, [], 'small')]));
    expect(run(small, 30).launches.some(l => l.kind === 'cannon')).toBe(true);
    expect(small.partPoses().get('small')!.x).toBeGreaterThan(5.5);

    const wide = buildWorld(course([big, free('circle', intake.x, intake.y, 1.4, 1.4, 0, [], 'wide')]));
    expect(run(wide, 120).launches).toEqual([]);
    expect(wide.partPoses().get('wide')!.x).toBeLessThan(5);
  });
});

describe('cannons and nailed parts', () => {
  it('[REQ-PRT-07][REQ-PRT-04] a cannon never fires a nailed part: it stays at its nail, with no launch', () => {
    const c = force('cannon', 4, 10, 0, 'c'); const intake = cannonIntakeCenter(c);
    // 対照: くぎのない同じ円は撃たれる。
    const loose = buildWorld(course([c, free('circle', intake.x, intake.y, 0.4, 0.4, 0, [], 'p')]));
    expect(run(loose, 90).launches.some(l => l.kind === 'cannon')).toBe(true);

    const nailed = buildWorld(course([c, free('circle', intake.x, intake.y, 0.4, 0.4, 0, [{ x: 0, y: 0 }], 'p')]));
    const ev = run(nailed, 90);
    const pose = nailed.partPoses().get('p')!;
    expect(ev.launches).toEqual([]);
    expect(Math.hypot(pose.x - intake.x, pose.y - intake.y)).toBeLessThan(0.05);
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
  it('[REQ-PRT-07] a cannon ignores the same body for CANNON_COOLDOWN of simulated time', () => {
    const c = force('cannon', 4, 10, 0, 'c');
    const { world, forces, ball } = stage(c);
    const intake = cannonIntakeCenter(c);
    const fired: number[] = [];
    for (let call = 1; call <= 70; call++) {
      ball.setTranslation(intake, true); ball.setLinvel({ x: 0, y: 0 }, true);
      world.step(); // 入口との交差を更新する
      forces.beforeStep();
      if (forces.takeLaunches().length > 0) fired.push(call);
    }
    expect(fired.length).toBeGreaterThanOrEqual(2);
    for (let i = 1; i < fired.length; i++) expect((fired[i] - fired[i - 1]) * FIXED_DT).toBeCloseTo(CANNON_COOLDOWN, 6);
  });
  it('[REQ-PRT-06] forgetting a body clears its cooldowns', () => {
    const { forces, ball } = stage(force('spring', 4.5, 10, 0, 's'));
    forces.onSensorEnter('s', 'spring', ball); expect(forces.takeLaunches()).toHaveLength(1);
    forces.forget(ball); forces.onSensorEnter('s', 'spring', ball); expect(forces.takeLaunches()).toHaveLength(1);
  });
  it('[REQ-PHY-02] removing a marble that sits in a cannon intake or a fan range leaves nothing stale', () => {
    const cannon = force('cannon', 4, 14, 0, 'c'); const intake = cannonIntakeCenter(cannon);
    const w = buildWorld(course([floor(10), force('fan', 0.6, 9.4, 0, 'f'), cannon]));
    w.addMarble(0, { x: intake.x, y: intake.y }); w.addMarble(1, { x: 2, y: 9.68 });
    run(w, 1); w.removeMarble(0); w.removeMarble(1);
    let events: ReturnType<typeof run> | undefined;
    expect(() => { events = run(w, 10); }).not.toThrow();
    expect(events!.launches).toEqual([]);
    w.addMarble(0, { x: intake.x, y: intake.y }); expect(run(w, 5).launches.some(l => l.kind === 'cannon')).toBe(true);
  });
});

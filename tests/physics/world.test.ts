import { beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, FRICTION, GRAVITY, RESTITUTION } from '../../src/config';
import { localToWorld } from '../../src/model/geometry';
import { initPhysics } from '../../src/physics/rapier';
import { buildWorld } from '../../src/physics/world';
import { course, domino, fixed, floor, free } from '../helpers/courses';
import { run } from '../helpers/physics';

beforeAll(initPhysics);

describe('buildWorld', () => {
  it('[REQ-PRT-02][REQ-PRT-03] body types follow mobility', () => {
    const w = buildWorld(course([fixed('rect', 4.5, 10, 2, 0.2, 0, 'f'), free('rect', 4.5, 5, 1, 0.2, 0, [], 'm')]));
    expect(w.bodyType('f')).toBe('fixed'); expect(w.bodyType('m')).toBe('dynamic');
  });
  it('[REQ-PRT-02] a fixed part never moves; [REQ-PRT-03] a free part falls', () => {
    const w = buildWorld(course([fixed('rect', 4.5, 10, 2, 0.2, 0, 'f'), free('rect', 4.5, 5, 1, 0.2, 0, [], 'm')]));
    run(w, 60);
    expect(w.pose('f')).toEqual({ x: 4.5, y: 10, angle: 0 }); expect(w.partPoses().has('f')).toBe(false);
    expect(w.partPoses().get('m')!.y).toBeGreaterThan(5.5);
  });
  it('[REQ-PHY-03] marbles pass through each other but rest on parts', () => {
    const w = buildWorld(course([floor(10)]));
    w.addMarble(0, { x: 4.5, y: 8 }); w.addMarble(1, { x: 4.5, y: 8 }); run(w, 240);
    const a = w.marble(0)!, b = w.marble(1)!;
    expect(a.y).toBeCloseTo(10 - 0.1 - 0.22, 1); expect(Math.abs(a.x - b.x)).toBeLessThan(0.01);
  });
  it('[REQ-PRT-04] a nailed free plank rotates around the nail', () => {
    const w = buildWorld(course([free('rect', 4.5, 10, 3, 0.2, 0, [{ x: -1, y: 0 }], 'p')])); run(w, 120);
    const pose = w.partPoses().get('p')!; const nail = localToWorld(pose, { x: -1, y: 0 });
    expect(Math.hypot(nail.x - 3.5, nail.y - 10)).toBeLessThan(0.03); expect(Math.abs(pose.angle)).toBeGreaterThan(0.3);
  });
  it('[REQ-TEC-07][AG-03] a fast marble does not tunnel through a thin floor', () => {
    const w = buildWorld(course([fixed('rect', 4.5, 10, 9, 0.05)])); w.addMarble(0, { x: 4.5, y: 2 }, { x: 0, y: 80 }); run(w, 120);
    expect(w.marble(0)!.y).toBeLessThan(10);
  });
  it('[REQ-CRS-03] side walls keep marbles and free parts inside', () => {
    const w = buildWorld(course([fixed('rect', 5, 8, 9, 0.2, 0.4), free('circle', 2, 6, 0.6, 0.6, 0, [], 'c')]));
    w.addMarble(0, { x: 8.5, y: 3 }, { x: 40, y: 0 }); run(w, 240);
    expect(w.marble(0)!.x).toBeLessThanOrEqual(9 - 0.22 + 0.02); expect(w.partPoses().get('c')!.x).toBeLessThanOrEqual(9 - 0.3 + 0.02);
  });
  it('[REQ-PRT-13] a free part that falls below the bottom is removed', () => {
    const w = buildWorld(course([free('rect', 4.5, 16, 1, 0.2, 0, [], 'm')], { height: 18 })); run(w, 120);
    expect(w.partPoses().has('m')).toBe(false); expect(w.bodyType('m')).toBeNull();
  });
  it('[REQ-PRT-13] a free part is removed 5u below the lowest part even in a tall world', () => {
    const w = buildWorld(course([fixed('rect', 4.5, 10, 2, 0.2), free('rect', 7, 5, 1, 0.2, 0, [], 'm')], { height: 180, goal: { x: 4.5, y: 12 } }));
    run(w, Math.round(1.2 / FIXED_DT)); expect(w.partPoses().has('m')).toBe(false);
  });
  it('[REQ-PRT-13] a toppled domino stays on the floor', () => {
    const w = buildWorld(course([floor(10), domino(4.5, 10, 0.4, 'd')])); run(w, 240);
    const d = w.partPoses().get('d')!; expect(Math.abs(d.angle)).toBeGreaterThan(1.2); expect(d.y).toBeGreaterThan(9);
  });
  it('[REQ-PRT-14][REQ-PHY-01] a rolling marble topples a domino', () => {
    const w = buildWorld(course([floor(10), domino(5, 10, 0, 'd')])); w.addMarble(0, { x: 2, y: 9.68 }, { x: 4, y: 0 }); run(w, 240);
    expect(Math.abs(w.partPoses().get('d')!.angle)).toBeGreaterThan(Math.PI / 4);
  });
  it('[REQ-PHY-04] a domino toppled by the first marble stays toppled for the marbles after it', () => {
    const w = buildWorld(course([floor(10), domino(5, 10, 0, 'd')]));
    expect(Math.abs(w.partPoses().get('d')!.angle)).toBe(0); // upright to begin with
    w.addMarble(0, { x: 2, y: 9.68 }, { x: 4, y: 0 }); // the first marble rolls in and topples it
    run(w, 240);
    const toppled = w.partPoses().get('d')!;
    expect(Math.abs(toppled.angle)).toBeGreaterThan(Math.PI / 4);
    // a second marble starts later, in the same world; nothing puts the domino back up
    w.addMarble(1, { x: 2, y: 9.68 }, { x: 4, y: 0 });
    run(w, 360);
    const after = w.partPoses().get('d')!;
    expect(Math.abs(after.angle)).toBeGreaterThan(Math.PI / 4); // still far from upright (0)
    expect(Math.abs(after.angle - toppled.angle)).toBeLessThan(0.5); // and where the first marble left it, not reset
    expect(w.marble(0)).not.toBeNull(); expect(w.marble(1)).not.toBeNull(); // both marbles lived in the one world
  });
  it('[REQ-PRT-12] every part has the same material', () => {
    const w = buildWorld(course([fixed('rect', 4.5, 10, 2, 0.2, 0, 'f'), free('circle', 4.5, 5, 0.6, 0.6, 0, [], 'm')]));
    expect(w.material('f')).toEqual({ friction: FRICTION, restitution: RESTITUTION }); expect(w.material('m')).toEqual(w.material('f'));
  });
  it('[REQ-RAC-10] a marble landing on a part emits a hit; [REQ-PRT-10] entering the goal is reported', () => {
    const w = buildWorld(course([floor(10)], { goal: { x: 4.5, y: 20 } }));
    w.addMarble(0, { x: 4.5, y: 8 }); w.addMarble(1, { x: 4.5, y: 18 });
    const ev = run(w, 120);
    expect(ev.hits.some(h => h.marble === 0 && h.speed > 0)).toBe(true); expect(ev.goalEnters).toContain(1);
  });
});

describe('buildWorld details', () => {
  it('[REQ-RAC-10] a marble hits a fixed part and a free part', () => {
    const onFixed = buildWorld(course([fixed('rect', 4.5, 10, 2, 0.2)]));
    onFixed.addMarble(0, { x: 4.5, y: 8 });
    expect(run(onFixed, 120).hits.some((h) => h.marble === 0 && h.speed > 0)).toBe(true);

    // くぎを中心に打った板は落ちずにその場にとどまる。そこへマーブルが落ちる。
    const onFree = buildWorld(course([free('rect', 4.5, 10, 2, 0.2, 0, [{ x: 0, y: 0 }], 'm')]));
    onFree.addMarble(0, { x: 4.5, y: 8 });
    expect(run(onFree, 120).hits.some((h) => h.marble === 0 && h.speed > 0)).toBe(true);
  });
  it('[REQ-RAC-10] a hit reports the speed the marble had before it landed, not the slower speed after the bounce', () => {
    const drop = 9.68 - 4; // the marble's centre rests at 9.68 on a floor whose top is 9.9
    const impact = Math.sqrt(2 * GRAVITY * drop);
    const w = buildWorld(course([floor(10)]));
    w.addMarble(0, { x: 4.5, y: 4 });
    let hit: number | null = null;
    let rebound = 0;
    for (let i = 0; i < 240 && hit === null; i++) {
      const found = w.step().hits.find((h) => h.marble === 0);
      if (found) {
        hit = found.speed;
        const v = w.marble(0)!;
        rebound = Math.hypot(v.vx, v.vy); // what linvel() says after the same step: the old, wrong value
      }
    }
    expect(hit).not.toBeNull();
    expect(Math.abs(hit! - impact) / impact).toBeLessThan(0.15);
    expect(hit!).toBeGreaterThan(rebound * 2); // the bounce keeps about RESTITUTION of the speed
  });
  it('[REQ-RAC-10] a marble pushed into a side wall with no parts nearby emits no hit', () => {
    const w = buildWorld(course([]));
    w.addMarble(0, { x: 0.5, y: 3 }, { x: -30, y: 0 });
    w.addMarble(1, { x: 8.5, y: 3 }, { x: 30, y: 0 });
    let minX = Infinity, maxX = -Infinity;
    const hits: unknown[] = [];
    for (let i = 0; i < 60; i++) {
      hits.push(...w.step().hits);
      minX = Math.min(minX, w.marble(0)!.x); maxX = Math.max(maxX, w.marble(1)!.x);
    }
    expect(hits).toEqual([]);
    // 壁には確かに当たって跳ね返っている（壁の内側の面は x=0 と x=9）。
    expect(minX).toBeGreaterThanOrEqual(0.22 - 0.02); expect(w.marble(0)!.vx).toBeGreaterThan(0);
    expect(maxX).toBeLessThanOrEqual(9 - 0.22 + 0.02); expect(w.marble(1)!.vx).toBeLessThan(0);
  });
  it('[REQ-RAC-10][REQ-PRT-10] passing through the goal sensor is reported as a goal enter, not a hit', () => {
    const w = buildWorld(course([], { goal: { x: 4.5, y: 10 } }));
    w.addMarble(0, { x: 4.5, y: 8 });
    const ev = run(w, 90);
    expect(ev.goalEnters).toContain(0); expect(ev.hits).toEqual([]);
    expect(w.marble(0)!.y).toBeGreaterThan(10.3);
  });
  it('[REQ-PHY-03] marbles never hit each other', () => {
    const w = buildWorld(course([]));
    w.addMarble(0, { x: 4.5, y: 8 }); w.addMarble(1, { x: 4.5, y: 8 });
    expect(run(w, 60).hits).toEqual([]);
  });
  it('the start marker has no body; the goal is a fixed body', () => {
    const c = course([]);
    const start = c.parts.find((p) => p.kind === 'start')!, goal = c.parts.find((p) => p.kind === 'goal')!;
    const w = buildWorld(c);
    expect(w.pose(start.id)).toBeNull(); expect(w.bodyType(start.id)).toBeNull();
    expect(w.bodyType(goal.id)).toBe('fixed');
    expect(w.pose(goal.id)).toEqual({ x: goal.x, y: goal.y, angle: 0 });
  });
  it('triangles and ellipses (convex colliders) build and come to rest on a floor', () => {
    const w = buildWorld(course([floor(10), free('triangle', 3, 8, 1, 0.8, 0, [], 't'), free('circle', 6, 8, 1, 0.5, 0, [], 'e')]));
    run(w, 240);
    for (const id of ['t', 'e']) { const p = w.partPoses().get(id)!; expect(p.y).toBeGreaterThan(8.5); expect(p.y).toBeLessThan(10); }
  });
  it('[REQ-PRT-13] a removed part is gone from every query and the world keeps running', () => {
    // 長さ6のくぎで吊られた板が、くぎのまわりを振れて、一番下の部品の 5u 下を越えて消える（アンカーも一緒に消える）。
    // 一番下の部品は板の最初の位置（下端 8.1）なので、振れ幅が 5.1 より大きい 6 にした。幅 9 の世界には収まらないので幅 30 にする。
    const w = buildWorld(course([free('rect', 10, 8, 1, 0.2, 0, [{ x: -6, y: 0 }], 'm'), floor(1)], { width: 30, height: 6 }));
    w.addMarble(0, { x: 4.5, y: 0 });
    run(w, 240);
    expect(w.pose('m')).toBeNull(); expect(w.bodyType('m')).toBeNull(); expect(w.material('m')).toBeNull();
    expect(w.partPoses().has('m')).toBe(false);
    run(w, 60); expect(w.marble(0)).not.toBeNull();
  });
  it('marbles can be removed, and an index cannot be added twice', () => {
    const w = buildWorld(course([floor(10)]));
    w.addMarble(0, { x: 4.5, y: 9.5 });
    expect(() => w.addMarble(0, { x: 1, y: 1 })).toThrow();
    w.removeMarble(0); w.removeMarble(0);
    expect(w.marble(0)).toBeNull();
    expect(run(w, 30).hits).toEqual([]);
    w.addMarble(0, { x: 4.5, y: 5 }); expect(w.marble(0)).not.toBeNull();
  });
});

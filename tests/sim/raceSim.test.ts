import { beforeAll, describe, expect, it } from 'vitest';
import { CANNON_CHARGE_SECONDS, FIXED_DT, MARBLE_COUNT, START_POS } from '../../src/config';
import { createCourse } from '../../src/model/course';
import { initPhysics } from '../../src/physics/rapier';
import { mulberry32 } from '../../src/sim/rng';
import { RaceSim, spawnPositions, type RaceEvent } from '../../src/sim/raceSim';
import { course, fixed, floor, force } from '../helpers/courses';

beforeAll(initPhysics);

/** n 回 step して、イベントを順に連結する。 */
function steps(sim: RaceSim, n: number): RaceEvent[] {
  const all: RaceEvent[] = [];
  for (let i = 0; i < n; i++) all.push(...sim.step());
  return all;
}

const stuckCourse = course([floor(3)], { goal: { x: 4.5, y: 30 } });

describe('mulberry32', () => {
  it('[REQ-PHY-05] gives the same sequence for the same seed, in [0, 1)', () => {
    const a = mulberry32(7), b = mulberry32(7), c = mulberry32(8);
    const xs = Array.from({ length: 50 }, () => a());
    expect(Array.from({ length: 50 }, () => b())).toEqual(xs);
    expect(xs.every((x) => x >= 0 && x < 1)).toBe(true);
    expect(Array.from({ length: 50 }, () => c())).not.toEqual(xs);
  });
});

describe('RaceSim', () => {
  it('[REQ-RAC-01] spawns eight marbles with distinct colors', () => {
    const s = new RaceSim(createCourse(1), { rng: mulberry32(1) });
    expect(s.marbles()).toHaveLength(8); expect(new Set(s.marbles().map(m => m.color)).size).toBe(8);
  });
  it('[REQ-PRT-09][REQ-PHY-05] the spawn row is centred on the start with ±0.01u jitter', () => {
    const start = { x: 4.5, y: 2, angle: 0 }; const a = spawnPositions(start, mulberry32(1));
    a.forEach((p, i) => { expect(Math.abs(p.x - (4.5 + (i - 3.5) * 0.6))).toBeLessThanOrEqual(0.01); expect(Math.abs(p.y - 2)).toBeLessThanOrEqual(0.01); });
    expect(spawnPositions(start, mulberry32(2))).not.toEqual(a);
  });
  it('[REQ-PRT-07][REQ-PHY-05] the race hands its rng to the physics, so cannon shots draw from the race seed', () => {
    // The start sits above a cannon: the middle marbles land on the tube, are taken in, and fired after the charge.
    const base = mulberry32(3); let calls = 0;
    const rng = (): number => { calls += 1; return base(); };
    const sim = new RaceSim(course([force('cannon', 4.5, 6, 0, 'c')]), { rng });
    const afterSpawn = calls;
    const launches = steps(sim, 240).filter((e) => e.type === 'launch' && e.kind === 'cannon').length;
    expect(launches).toBeGreaterThan(0);
    expect(calls).toBeGreaterThan(afterSpawn);
  });
  it('[REQ-PRT-07] a held marble stays running in the race, hidden, at the cannon centre; its launch event comes at the step it is fired', () => {
    const sim = new RaceSim(course([force('cannon', 4.5, 6, 0, 'c')]), { rng: mulberry32(3) });
    expect(sim.marbles().every((m) => !m.inCannon)).toBe(true);
    expect(sim.held()).toEqual({ cannons: new Map(), marbles: new Set(), parts: new Set() });
    const events: RaceEvent[][] = []; let step = 0;
    const next = (): void => { step += 1; events[step] = sim.step(); };
    const launches = (n: number): number => (events[n] ?? []).filter((e) => e.type === 'launch').length;

    while (step < 200 && !sim.marbles().some((m) => m.inCannon)) next();
    const taken = step; const inside = sim.marbles().filter((m) => m.inCannon);
    expect(inside.length).toBeGreaterThan(0);
    for (const m of inside) {
      expect(m.status).toBe('running');
      expect([m.x, m.y, m.vx, m.vy].map((n) => +n.toFixed(6))).toEqual([4.5, 6, 0, 0]); // the middle of the tube, not moving
    }
    expect(sim.held().marbles).toEqual(new Set(inside.map((m) => m.index)));
    expect(sim.held().cannons.get('c')).toBe(0);

    const charge = Math.round(CANNON_CHARGE_SECONDS / FIXED_DT);
    while (step < taken + charge - 1) { next(); expect(launches(step)).toBe(0); }
    expect(inside.every((m) => sim.marbles()[m.index]!.inCannon)).toBe(true); // still held one step before
    next();
    expect(launches(step)).toBe(inside.length); // the launch events come at the step they leave the cannon
    for (const m of inside) {
      const now = sim.marbles()[m.index]!;
      expect(now.inCannon).toBe(false); expect(now.status).toBe('running'); expect(now.vx).toBeGreaterThan(20);
    }
  });
  it('[REQ-PHY-05] the same seed gives an identical race', () => {
    const c = course([fixed('rect', 4.5, 8, 6, 0.2, 0.3), fixed('circle', 3, 14, 0.8, 0.8)]);
    const a = new RaceSim(c, { rng: mulberry32(42) }), b = new RaceSim(c, { rng: mulberry32(42) });
    steps(a, 600); steps(b, 600); expect(a.marbles()).toEqual(b.marbles());
  });
  it('[REQ-PRT-10] marbles that touch the goal finish with unique ranks; [AG-04] the race is then over', () => {
    const s = new RaceSim(course([], { goal: { x: 4.5, y: 8 }, goalSize: { w: 9, h: 0.6 } }), { rng: mulberry32(3) });
    const ev = steps(s, 240);
    expect(ev.filter(e => e.type === 'finish')).toHaveLength(8);
    expect(s.marbles().map(m => m.rank).sort((x, y) => x! - y!)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]); expect(s.isOver()).toBe(true);
  });
  it('[REQ-RAC-06] a marble that falls below the bottom is out (fell)', () => {
    const s = new RaceSim(course([], { height: 18, goal: { x: 8.5, y: 16 }, goalSize: { w: 0.6, h: 0.6 } }), { rng: mulberry32(4) }); steps(s, 240);
    expect(s.marbles().every(m => m.status === 'out')).toBe(true); expect(s.isOver()).toBe(true);
  });
  it('[REQ-RAC-06] a marble is out once it falls 2u below the lowest part, not the bottom of the world', () => {
    const s = new RaceSim(course([], { height: 180, goal: { x: 8.5, y: 6 }, goalSize: { w: 0.6, h: 0.6 } }), { rng: mulberry32(8) });
    steps(s, Math.round(0.8 / FIXED_DT)); // 一番下はゴールの下端 6.3 → 8.3 より下で失格。y=2 から落ちて 0.6 秒弱
    expect(s.marbles().every(m => m.status === 'out')).toBe(true);
  });
  it('[REQ-RAC-06] a marble that stays still for 10 s is out (stuck)', () => {
    const s = new RaceSim(stuckCourse, { rng: mulberry32(5) });
    steps(s, Math.round(9.5 / FIXED_DT)); expect(s.marbles().every(m => m.status === 'running')).toBe(true);
    const ev = steps(s, Math.round(1.5 / FIXED_DT));
    expect(s.marbles().every(m => m.status === 'out')).toBe(true); expect(ev.filter(e => e.type === 'out' && e.reason === 'stuck')).toHaveLength(8);
  });
  it('[REQ-RAC-07][AG-04] end() marks running marbles unranked and ends the race', () => {
    const s = new RaceSim(stuckCourse, { rng: mulberry32(6) }); steps(s, 60);
    const r = s.end(); expect(r.every(e => e.status === 'unranked' && e.rank === null)).toBe(true); expect(s.isOver()).toBe(true);
  });
  it('[REQ-RAC-10] hit events are forwarded', () => {
    const s = new RaceSim(stuckCourse, { rng: mulberry32(7) }); expect(steps(s, 120).some(e => e.type === 'hit')).toBe(true);
  });

  it('[REQ-PRT-09] the row is centred on the start marker wherever it is; with no start it uses START_POS', () => {
    const at = (c: ReturnType<typeof course>) => new RaceSim(c, { rng: mulberry32(8) }).marbles();
    at(course([], { start: { x: 3.2, y: 5 } })).forEach((m, i) => {
      expect(Math.abs(m.x - (3.2 + (i - 3.5) * 0.6))).toBeLessThanOrEqual(0.01); expect(Math.abs(m.y - 5)).toBeLessThanOrEqual(0.01);
    });
    at(course([], { start: null })).forEach((m, i) => {
      expect(Math.abs(m.x - (START_POS.x + (i - 3.5) * 0.6))).toBeLessThanOrEqual(0.01); expect(Math.abs(m.y - START_POS.y)).toBeLessThanOrEqual(0.01);
    });
  });
  it('[REQ-RAC-11] running marbles report their velocity', () => {
    const s = new RaceSim(course([], { goal: null }), { rng: mulberry32(9) }); steps(s, 30);
    expect(s.marbles().every(m => m.vy > 0)).toBe(true);
  });
  it('[REQ-RAC-11] finished and out marbles report zero velocity', () => {
    // 幅 0.6 のゴールは x=2.4 のマーブル 0 だけに触れる。ほかの 7 個は落ちて失格する。
    const s = new RaceSim(course([], { height: 18, goal: { x: 2.4, y: 6 }, goalSize: { w: 0.6, h: 0.6 } }), { rng: mulberry32(9) });
    steps(s, 30); expect(s.marbles().every(m => m.status === 'running' && m.vy > 0)).toBe(true);
    steps(s, 240);
    const views = s.marbles(); expect(views[0]!.status).toBe('finished'); expect(views.slice(1).every(m => m.status === 'out')).toBe(true);
    expect(views.every(m => m.vx === 0 && m.vy === 0)).toBe(true);
  });
  it('[REQ-RAC-01] works without an injected rng', () => {
    const s = new RaceSim(createCourse(1)); expect(s.marbles()).toHaveLength(MARBLE_COUNT);
    expect(s.marbles().every((m) => m.status === 'running' && m.rank === null)).toBe(true);
  });
  it('[REQ-PRT-10] a finished marble keeps its last position and the others keep racing', () => {
    // 幅 0.6 のゴールは x=2.4 のマーブル 0 だけに触れる。ほかのマーブルは、一番下の部品（下端 24 → 失格は 26 より下）まで落ち続ける。
    const low = fixed('rect', 8.5, 23.9, 0.4, 0.2);
    const s = new RaceSim(course([low], { height: 30, goal: { x: 2.4, y: 6 }, goalSize: { w: 0.6, h: 0.6 } }), { rng: mulberry32(9) });
    const ev = steps(s, 120);
    expect(ev.filter((e) => e.type === 'finish')).toEqual([{ type: 'finish', marble: 0, rank: 1 }]);
    const frozen = s.marbles()[0]!; expect(frozen.status).toBe('finished'); expect(frozen.rank).toBe(1);
    expect(frozen.y).toBeGreaterThan(5); expect(frozen.y).toBeLessThan(7);
    expect(s.isOver()).toBe(false); expect(s.marbles()).toHaveLength(MARBLE_COUNT);
    steps(s, 120); expect(s.marbles()[0]).toEqual(frozen);
  });
  it('[REQ-PRT-10][REQ-RAC-06][REQ-RAC-07] result() lists finished by rank, then unranked, then out', () => {
    // 床（x 0..4.5）に乗るのが 0..3、ゴール（x 5.2..7）に入るのが 5..7、どちらにも触れずに落ちるのが 4。
    const c = course([fixed('rect', 2.25, 6, 4.5, 0.2)], { height: 18, goal: { x: 6.1, y: 14 }, goalSize: { w: 1.8, h: 0.6 } });
    const s = new RaceSim(c, { rng: mulberry32(10) }); steps(s, 240);
    expect(s.isOver()).toBe(false);
    const r = s.end();
    expect(r.map((e) => [e.marble, e.status, e.rank])).toEqual([
      ...r.slice(0, 3).map((e, i) => [e.marble, 'finished', i + 1]),
      [0, 'unranked', null], [1, 'unranked', null], [2, 'unranked', null], [3, 'unranked', null],
      [4, 'out', null],
    ]);
    expect(r.slice(0, 3).map((e) => e.marble).sort()).toEqual([5, 6, 7]);
    expect(r.every((e, i) => e.color === s.marbles()[e.marble]!.color && (i < 3 || e.rank === null))).toBe(true);
  });
  it('[REQ-RAC-07] after the race is over step() does nothing, end() is idempotent and time stops', () => {
    const s = new RaceSim(stuckCourse, { rng: mulberry32(6) }); steps(s, 60);
    expect(s.time).toBeCloseTo(60 * FIXED_DT, 12);
    const first = s.end(); const after = s.marbles();
    expect(s.step()).toEqual([]); expect(s.time).toBeCloseTo(60 * FIXED_DT, 12);
    expect(s.end()).toEqual(first); expect(s.marbles()).toEqual(after);
  });
  it('[REQ-RAC-10] spring launches are forwarded with the part id', () => {
    const s = new RaceSim(course([force('spring', 4.5, 6, 0, 'sp')], { goal: { x: 4.5, y: 30 } }), { rng: mulberry32(12) });
    const launches = steps(s, 120).filter((e) => e.type === 'launch');
    expect(launches.length).toBeGreaterThan(0); expect(launches.every((e) => e.type === 'launch' && e.partId === 'sp' && e.kind === 'spring')).toBe(true);
  });
  it('dispose() may be called twice, and the final marbles stay readable', () => {
    const s = new RaceSim(stuckCourse, { rng: mulberry32(13) }); steps(s, 30); const before = s.marbles();
    s.dispose(); s.dispose();
    expect(s.marbles()).toEqual(before); expect(s.step()).toEqual([]); expect(s.partPoses().size).toBe(0);
  });
});

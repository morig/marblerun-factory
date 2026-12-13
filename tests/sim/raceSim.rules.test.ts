// RaceSim の判定ルールを、台本どおりに動く偽の物理世界で確かめる。実物理では作りにくい状況（途中で一瞬だけ動く、同じステップに複数がゴールする）を使うため。
import { describe, expect, it, vi } from 'vitest';
import { FIXED_DT, MARBLE_OUT_MARGIN, STUCK_SECONDS, STUCK_SPEED } from '../../src/config';
import type { HeldState, MarbleBodyState, PhysicsWorld, StepEvents } from '../../src/physics/world';
import type { Pose, Vec2 } from '../../src/model/types';
import { courseBottom } from '../../src/model/course';
import { RaceSim, type RaceEvent } from '../../src/sim/raceSim';
import { mulberry32 } from '../../src/sim/rng';
import { course } from '../helpers/courses';

const hoisted = vi.hoisted(() => ({ world: null as unknown }));
vi.mock('../../src/physics/world', () => ({ buildWorld: () => hoisted.world }));

const STUCK_STEPS = Math.round(STUCK_SECONDS / FIXED_DT);
const HEIGHT = 36;
/** 落下で失格になる境目: 一番下の部品（ここではゴール）の下端 + MARBLE_OUT_MARGIN。 */
const FALL_LIMIT = courseBottom(course([], { height: HEIGHT })) + MARBLE_OUT_MARGIN;

/** 台本どおりに答える偽の世界。stepNo は 1 から数える。 */
class FakeWorld implements PhysicsWorld {
  stepNo = 0;
  stepCalls = 0;
  disposeCalls = 0;
  readonly removed: number[] = [];
  private readonly alive = new Set<number>();
  /** そのステップ・そのマーブルの状態。既定は原点で静止。 */
  body: (stepNo: number, index: number) => Partial<MarbleBodyState> = () => ({});
  events: (stepNo: number) => Partial<StepEvents> = () => ({});

  step(): StepEvents {
    this.stepCalls++;
    this.stepNo++;
    return { hits: [], goalEnters: [], launches: [], ...this.events(this.stepNo) };
  }
  addMarble(index: number, _at: Vec2): void { this.alive.add(index); }
  removeMarble(index: number): void { this.alive.delete(index); this.removed.push(index); }
  marble(index: number): MarbleBodyState | null {
    if (!this.alive.has(index)) return null;
    return { x: index, y: 1, angle: 0, vx: 0, vy: 0, ...this.body(this.stepNo, index) };
  }
  partPoses(): Map<string, Pose> { return new Map(); }
  pose(): Pose | null { return null; }
  bodyType(): null { return null; }
  material(): null { return null; }
  held(): HeldState { return { cannons: new Map(), marbles: new Set(), parts: new Set() }; }
  dispose(): void { this.disposeCalls++; }
}

function setup(configure: (w: FakeWorld) => void = () => {}): { sim: RaceSim; world: FakeWorld } {
  const world = new FakeWorld();
  configure(world);
  hoisted.world = world;
  return { sim: new RaceSim(course([], { height: HEIGHT }), { rng: mulberry32(1) }), world };
}

function steps(sim: RaceSim, n: number): RaceEvent[] {
  const all: RaceEvent[] = [];
  for (let i = 0; i < n; i++) all.push(...sim.step());
  return all;
}

const outs = (ev: RaceEvent[]) => ev.filter((e) => e.type === 'out');

describe('RaceSim stuck rule', () => {
  it('[REQ-RAC-06] stuck needs STUCK_SECONDS in a row: the last step of the 10 s is the one that counts', () => {
    const { sim } = setup();
    expect(steps(sim, STUCK_STEPS - 1)).toEqual([]);
    expect(sim.marbles().every((m) => m.status === 'running')).toBe(true);
    const ev = steps(sim, 1);
    expect(outs(ev)).toHaveLength(8); expect(ev.every((e) => e.type === 'out' && e.reason === 'stuck')).toBe(true);
    expect(sim.isOver()).toBe(true);
  });
  it('[REQ-RAC-06] one moving step restarts the clock, so time spent still earlier does not add up', () => {
    const blip = 600;
    const { sim } = setup((w) => { w.body = (n, i) => (i === 0 && n === blip ? { vx: 1 } : {}); });
    const first = steps(sim, STUCK_STEPS);
    expect(outs(first).map((e) => e.type === 'out' && e.marble).sort()).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(sim.marbles()[0]!.status).toBe('running');
    expect(steps(sim, blip - 1)).toEqual([]); // blip + STUCK_STEPS - 1 steps in
    expect(sim.marbles()[0]!.status).toBe('running');
    expect(steps(sim, 1)).toEqual([{ type: 'out', marble: 0, reason: 'stuck' }]); // blip + STUCK_STEPS steps in
    expect(sim.isOver()).toBe(true);
  });
  it('[REQ-RAC-06] a speed of exactly STUCK_SPEED is still moving; just below it is still', () => {
    const { sim } = setup((w) => {
      w.body = (_n, i) => (i === 0 ? { vx: STUCK_SPEED } : i === 1 ? { vx: STUCK_SPEED * 0.99 } : {});
    });
    const ev = steps(sim, STUCK_STEPS);
    expect(outs(ev).map((e) => e.type === 'out' && e.marble)).not.toContain(0);
    expect(outs(ev).map((e) => e.type === 'out' && e.marble)).toContain(1);
  });
});

describe('RaceSim fall rule', () => {
  it('[REQ-RAC-06] out(fell) only when the centre is strictly below the lowest part + MARBLE_OUT_MARGIN', () => {
    const limit = FALL_LIMIT;
    const { sim } = setup((w) => { w.body = (n, i) => (i === 0 ? { y: n === 1 ? limit : limit + 0.001 } : {}); });
    expect(sim.step()).toEqual([]); expect(sim.marbles()[0]!.status).toBe('running');
    expect(sim.step()).toEqual([{ type: 'out', marble: 0, reason: 'fell' }]);
    expect(sim.marbles()[0]).toMatchObject({ status: 'out', rank: null, y: limit + 0.001 });
  });
});

describe('RaceSim goal rule', () => {
  it('[REQ-PRT-10] marbles entering together are ranked in goalEnters order, duplicates ignored', () => {
    const { sim } = setup((w) => { w.events = (n) => (n === 1 ? { goalEnters: [5, 2, 5, 7] } : {}); });
    expect(sim.step()).toEqual([
      { type: 'finish', marble: 5, rank: 1 }, { type: 'finish', marble: 2, rank: 2 }, { type: 'finish', marble: 7, rank: 3 },
    ]);
  });
  it('[REQ-PRT-10] ranks are never reused, and a finished or out marble ignores later events', () => {
    const { sim } = setup((w) => {
      w.body = (_n, i) => (i === 3 ? { y: FALL_LIMIT + 1 } : {});
      w.events = (n) => (n === 1 ? { goalEnters: [4] } : n === 2 ? { goalEnters: [4, 3, 0] } : {});
    });
    expect(sim.step()).toEqual([{ type: 'finish', marble: 4, rank: 1 }, { type: 'out', marble: 3, reason: 'fell' }]);
    expect(sim.step()).toEqual([{ type: 'finish', marble: 0, rank: 2 }]);
    const m = sim.marbles();
    expect(m[4]).toMatchObject({ status: 'finished', rank: 1 }); expect(m[3]).toMatchObject({ status: 'out', rank: null });
    expect(m[0]).toMatchObject({ status: 'finished', rank: 2 });
  });
  it('[REQ-PRT-10] a marble that finishes is not also counted as stuck', () => {
    const { sim } = setup((w) => { w.events = (n) => (n === STUCK_STEPS ? { goalEnters: [0] } : {}); });
    const ev = steps(sim, STUCK_STEPS);
    expect(ev.filter((e) => e.type === 'finish')).toEqual([{ type: 'finish', marble: 0, rank: 1 }]);
    expect(outs(ev)).toHaveLength(7);
  });
  it('[REQ-PRT-10] a finishing marble leaves its last position behind and its body is removed', () => {
    const { sim, world } = setup((w) => {
      w.body = (n, i) => (i === 2 ? { x: 2 + n, y: 3, angle: 0.5 } : {});
      w.events = (n) => (n === 3 ? { goalEnters: [2] } : {});
    });
    steps(sim, 6);
    expect(sim.marbles()[2]).toMatchObject({ x: 5, y: 3, angle: 0.5, status: 'finished', rank: 1 });
    expect(world.removed).toEqual([2]);
    expect(sim.marbles()).toHaveLength(8);
  });
});

describe('RaceSim events', () => {
  it('[REQ-RAC-10] hits count only for marbles still running; launches pass through', () => {
    const { sim } = setup((w) => {
      w.events = (n) => (n === 1
        ? { goalEnters: [3], hits: [{ marble: 3, speed: 4 }, { marble: 4, speed: 2.5 }], launches: [{ partId: 'sp', kind: 'spring' }] }
        : n === 2 ? { hits: [{ marble: 3, speed: 9 }, { marble: 1, speed: 1 }], launches: [{ partId: 'c', kind: 'cannon' }] } : {});
    });
    // 同じステップでゴールしたマーブルの接触は、ゴールより前に起きたものとして数える。
    expect(sim.step()).toEqual([
      { type: 'hit', marble: 3, speed: 4 }, { type: 'hit', marble: 4, speed: 2.5 }, { type: 'launch', partId: 'sp', kind: 'spring' },
      { type: 'finish', marble: 3, rank: 1 },
    ]);
    expect(sim.step()).toEqual([{ type: 'hit', marble: 1, speed: 1 }, { type: 'launch', partId: 'c', kind: 'cannon' }]);
  });
});

describe('RaceSim lifecycle', () => {
  it('[REQ-RAC-07][AG-04] time counts simulated steps; after the race is over step() does not touch the world', () => {
    const { sim, world } = setup();
    steps(sim, 10); expect(sim.time).toBeCloseTo(10 * FIXED_DT, 12);
    sim.end(); expect(sim.isOver()).toBe(true);
    expect(sim.step()).toEqual([]); expect(world.stepCalls).toBe(10); expect(sim.time).toBeCloseTo(10 * FIXED_DT, 12);
  });
  it('[REQ-RAC-07] end() removes every running body and ranks nobody; a second call changes nothing', () => {
    const { sim, world } = setup((w) => { w.events = (n) => (n === 1 ? { goalEnters: [1] } : {}); });
    sim.step();
    const r = sim.end();
    expect(r.map((e) => [e.marble, e.status, e.rank])).toEqual([
      [1, 'finished', 1], [0, 'unranked', null], [2, 'unranked', null], [3, 'unranked', null],
      [4, 'unranked', null], [5, 'unranked', null], [6, 'unranked', null], [7, 'unranked', null],
    ]);
    expect([...world.removed].sort()).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(sim.end()).toEqual(r); expect(world.removed).toHaveLength(8);
  });
  it('[REQ-RAC-06][REQ-RAC-07] result() orders out marbles by index after unranked ones', () => {
    const lost = FALL_LIMIT + 1;
    const { sim } = setup((w) => {
      w.body = (_n, i) => (i === 6 || i === 2 ? { y: lost } : {});
      w.events = (n) => (n === 2 ? { goalEnters: [5, 0] } : {});
    });
    steps(sim, 2);
    // 走行中のマーブルは結果に入らない。
    expect(sim.result().map((e) => [e.marble, e.status])).toEqual([[5, 'finished'], [0, 'finished'], [2, 'out'], [6, 'out']]);
    sim.end();
    expect(sim.result().map((e) => [e.marble, e.status])).toEqual([
      [5, 'finished'], [0, 'finished'], [1, 'unranked'], [3, 'unranked'], [4, 'unranked'], [7, 'unranked'], [2, 'out'], [6, 'out'],
    ]);
  });
  it('dispose() frees the world once and keeps the final marbles readable', () => {
    const { sim, world } = setup(); steps(sim, 3); const before = sim.marbles();
    sim.dispose(); sim.dispose();
    expect(world.disposeCalls).toBe(1); expect(sim.marbles()).toEqual(before); expect(sim.step()).toEqual([]); expect(world.stepCalls).toBe(3);
  });
});

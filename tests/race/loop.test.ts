import { describe, expect, it } from 'vitest';
import { FIXED_DT, MAX_STEPS_PER_FRAME, TRAIL_FRAMES, TRAIL_MIN_SPEED } from '../../src/config';
import { interpolateMarbles, stepsForFrame, TrailBuffer } from '../../src/race/loop';
import type { MarbleView } from '../../src/sim/raceSim';

const marble = (over: Partial<MarbleView> = {}): MarbleView => ({
  index: 0, color: '#e53935', x: 0, y: 0, angle: 0, vx: 0, vy: 0, status: 'running', rank: null, inCannon: false, ...over,
});

describe('stepsForFrame', () => {
  it('[REQ-ENV-04] a long frame gap runs at most 8 steps and drops the rest', () => {
    expect(stepsForFrame(0, 5)).toEqual({ steps: 8, acc: 0 });
    expect(MAX_STEPS_PER_FRAME).toBe(8);
  });

  it('a normal frame runs whole steps and carries the remainder', () => {
    const a = stepsForFrame(0, 1 / 60);
    expect(a.steps).toBe(2);
    expect(a.acc).toBeCloseTo(0, 6);
    const b = stepsForFrame(0.004, 1 / 120);
    expect(b.steps).toBe(1);
    expect(b.acc).toBeCloseTo(0.004, 6);
  });

  it('a frame shorter than one step runs none and keeps the time for the next frame', () => {
    const a = stepsForFrame(0, FIXED_DT / 2);
    expect(a.steps).toBe(0);
    expect(a.acc).toBeCloseTo(FIXED_DT / 2, 9);
    expect(stepsForFrame(a.acc, FIXED_DT / 2).steps).toBe(1);
  });

  it('reaching the cap drops the remainder, so a slow frame cannot snowball', () => {
    const r = stepsForFrame(0, MAX_STEPS_PER_FRAME * FIXED_DT + FIXED_DT / 2);
    expect(r).toEqual({ steps: 8, acc: 0 });
  });

  it('the remainder is never negative, and bad frame times add nothing', () => {
    for (const dt of [0, -1, NaN, Infinity]) {
      const r = stepsForFrame(0.001, dt);
      expect(r.steps).toBe(0);
      expect(r.acc).toBeCloseTo(0.001, 9);
    }
    for (let i = 1; i <= 50; i++) expect(stepsForFrame(0, i * FIXED_DT).acc).toBeGreaterThanOrEqual(0);
  });
});

describe('interpolateMarbles', () => {
  it('[REQ-RAC-11] marbles are drawn between the last two physics states', () => {
    const a = marble();
    expect(interpolateMarbles([a], [{ ...a, x: 2, y: 4, angle: 1 }], 0.25)[0]).toMatchObject({
      x: 0.5, y: 1, angle: 0.25, color: '#e53935',
    });
  });

  it('turns the short way round the circle', () => {
    const out = interpolateMarbles([marble({ angle: 3 })], [marble({ angle: -3 })], 0.5)[0];
    // 3 -> -3 is a turn of 2π − 6 ≈ 0.283 through π, not −6 back through 0
    expect(Math.cos(out.angle)).toBeLessThan(-0.99);
  });

  it('alpha 0 is the previous state and alpha 1 the current one', () => {
    const a = marble({ x: 1, y: 1, angle: 0.5 });
    const b = marble({ x: 3, y: 5, angle: 1.5 });
    expect(interpolateMarbles([a], [b], 0)[0]).toMatchObject({ x: 1, y: 1, angle: 0.5 });
    expect(interpolateMarbles([a], [b], 1)[0]).toMatchObject({ x: 3, y: 5, angle: 1.5 });
  });

  it('a marble with no previous state is drawn where it is', () => {
    expect(interpolateMarbles([], [marble({ x: 7, y: 8, angle: 2 })], 0.5)[0]).toMatchObject({ x: 7, y: 8, angle: 2 });
  });

  it('draws one entry per current marble, in order, with its own colour', () => {
    const out = interpolateMarbles(
      [marble({ index: 0 }), marble({ index: 1, color: '#1e88e5' })],
      [marble({ index: 0, x: 1 }), marble({ index: 1, color: '#1e88e5', x: 2 })],
      0.5,
    );
    expect(out.map((m) => m.color)).toEqual(['#e53935', '#1e88e5']);
    expect(out.map((m) => m.x)).toEqual([0.5, 1]);
  });
});

describe('interpolateMarbles and the cannon', () => {
  it('[REQ-PRT-07] interpolated marbles carry hidden while in a cannon', () => {
    const a = marble({ index: 0, x: 1 }); const b = marble({ index: 1, color: '#1e88e5', x: 2 });
    const out = interpolateMarbles([a, b], [{ ...a, inCannon: true }, b], 0.5);
    expect(out.map((m) => m.hidden)).toEqual([true, false]);
    // no earlier state: still carried
    expect(interpolateMarbles([], [marble({ inCannon: true })], 0.5)[0].hidden).toBe(true);
    expect(interpolateMarbles([], [marble()], 0.5)[0].hidden).toBe(false);
  });

  it('[REQ-PRT-07] the marble that has just been fired is drawn again, coming out of the tube', () => {
    const held = marble({ x: 0, inCannon: true }); const fired = marble({ x: 0.9 });
    const m = interpolateMarbles([held], [fired], 0.5)[0];
    expect(m.hidden).toBe(false); expect(m.x).toBeCloseTo(0.45, 9);
  });
});

describe('TrailBuffer', () => {
  it('[REQ-RAC-11] a fast marble leaves a trail of at most 8 positions; a slow one leaves none', () => {
    const t = new TrailBuffer(TRAIL_FRAMES, TRAIL_MIN_SPEED);
    for (let i = 0; i < 12; i++) t.push(0, { x: i * 0.2, y: 0 }, 1 / 60); // 12 u/s
    expect(t.get(0)).toHaveLength(8);
    for (let i = 0; i < 3; i++) t.push(1, { x: i * 0.01, y: 0 }, 1 / 60); // 0.6 u/s
    expect(t.get(1)).toEqual([]);
  });

  it('keeps the newest positions, oldest first', () => {
    const t = new TrailBuffer(3, 1);
    for (let i = 0; i < 6; i++) t.push(0, { x: i, y: 0 }, 1 / 60);
    expect(t.get(0).map((p) => p.x)).toEqual([3, 4, 5]);
  });

  it('empties the trail as soon as the marble slows to the minimum speed', () => {
    const t = new TrailBuffer(8, 6);
    for (let i = 0; i < 5; i++) t.push(0, { x: i * 0.2, y: 0 }, 1 / 60);
    expect(t.get(0).length).toBeGreaterThan(0);
    t.push(0, { x: 0.8 + 5 / 60, y: 0 }, 1 / 60); // 5 u/s, below the 6 u/s minimum
    expect(t.get(0)).toEqual([]);
  });

  it('follows each marble separately, and a trail can be cleared', () => {
    const t = new TrailBuffer(8, 1);
    for (let i = 0; i < 4; i++) {
      t.push(0, { x: i, y: 0 }, 1 / 60);
      t.push(1, { x: 0, y: i }, 1 / 60);
    }
    expect(t.get(0).every((p) => p.y === 0)).toBe(true);
    expect(t.get(1).every((p) => p.x === 0)).toBe(true);
    t.clear(0);
    expect(t.get(0)).toEqual([]);
    expect(t.get(1).length).toBeGreaterThan(0);
  });

  it('ignores a push that covers no time', () => {
    const t = new TrailBuffer(8, 1);
    for (let i = 0; i < 3; i++) t.push(0, { x: i, y: 0 }, 1 / 60);
    const before = t.get(0).length;
    t.push(0, { x: 99, y: 0 }, 0);
    t.push(0, { x: 99, y: 0 }, NaN);
    expect(t.get(0)).toHaveLength(before);
  });
});

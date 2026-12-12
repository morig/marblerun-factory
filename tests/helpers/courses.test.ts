import { describe, expect, it } from 'vitest';
import { DEFAULT_SIZES } from '../../src/config';
import { course, domino, fixed, floor, force, free } from './courses';

describe('test helpers', () => {
  it('course() adds start and goal with default sizes unless null, and goalSize overrides the goal', () => {
    const c = course([]);
    expect(c.height).toBe(36);
    expect(c.parts.find((p) => p.kind === 'start')).toMatchObject({ x: 4.5, y: 2, ...DEFAULT_SIZES.start });
    expect(c.parts.find((p) => p.kind === 'goal')).toMatchObject({ x: 4.5, y: 34, ...DEFAULT_SIZES.goal });
    expect(course([], { start: null, goal: null }).parts).toEqual([]);
    const big = course([], { height: 20, goal: { x: 3, y: 10 }, goalSize: { w: 5, h: 1 } });
    expect(big.parts.find((p) => p.kind === 'goal')).toMatchObject({ x: 3, y: 10, w: 5, h: 1 });
  });

  it('domino() stands on the top surface of a floor at floorY', () => {
    const f = floor(10);
    expect(f).toMatchObject({ kind: 'shape', mobility: 'fixed', shape: 'rect', x: 4.5, y: 10, w: 9, h: 0.2 });
    const d = domino(3, 10);
    expect(d).toMatchObject({ x: 3, w: 0.15, h: 1.2, mobility: 'free' });
    expect(d.y + d.h / 2).toBeCloseTo(f.y - f.h / 2);
  });

  it('builders keep ids when given and generate them otherwise', () => {
    expect(fixed('rect', 1, 2, 3, 4, 0, 'a').id).toBe('a');
    expect(free('circle', 1, 2, 3, 4, 0, [{ x: 0, y: 0 }], 'b')).toMatchObject({ id: 'b', mobility: 'free', nails: [{ x: 0, y: 0 }] });
    expect(force('fan', 1, 2, 0.5, 'c')).toMatchObject({ id: 'c', kind: 'fan', angle: 0.5, ...DEFAULT_SIZES.fan });
    expect(fixed('rect', 1, 2, 3, 4).id).not.toBe(fixed('rect', 1, 2, 3, 4).id);
  });
});

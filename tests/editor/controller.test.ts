import { describe, expect, it } from 'vitest';
import { PART_MAX_SIZE, PART_MIN_SIZE } from '../../src/config';
import { resizePart, rotatePart } from '../../src/editor/controller';
import { localToWorld } from '../../src/model/geometry';
import type { Part, ShapePart } from '../../src/model/types';
import { fixed, force, free } from '../helpers/courses';

const corner = (p: Part, sx: number, sy: number) => localToWorld(p, { x: (sx * p.w) / 2, y: (sy * p.h) / 2 });

describe('resizePart', () => {
  it('[REQ-PRT-11] dragging the se corner changes w and h separately and keeps the nw corner where it was', () => {
    const p = fixed('rect', 10, 10, 2, 1, 0.3);
    // One unit along the part's own x axis, half a unit along its own y axis.
    const delta = { x: Math.cos(0.3) * 1 - Math.sin(0.3) * 0.5, y: Math.sin(0.3) * 1 + Math.cos(0.3) * 0.5 };
    const r = resizePart(p, 'se', delta);
    expect(r.w).toBeCloseTo(3);
    expect(r.h).toBeCloseTo(1.5);
    expect(r.angle).toBe(0.3);
    const before = corner(p, -1, -1);
    const after = corner(r, -1, -1);
    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
  });

  it('[REQ-PRT-11] each corner keeps its opposite corner fixed', () => {
    const p = force('cannon', 5, 5, -0.7);
    for (const [handle, sx, sy] of [['nw', -1, -1], ['ne', 1, -1], ['sw', -1, 1], ['se', 1, 1]] as const) {
      const r = resizePart(p, handle, { x: 0.4, y: -0.3 });
      const before = corner(p, -sx, -sy);
      const after = corner(r, -sx, -sy);
      expect(after.x).toBeCloseTo(before.x);
      expect(after.y).toBeCloseTo(before.y);
    }
  });

  it('[REQ-PRT-11] sizes are clamped to the allowed range, and the opposite corner still stays put', () => {
    const p = fixed('rect', 10, 10, 2, 1);
    const tiny = resizePart(p, 'se', { x: -50, y: -50 });
    expect(tiny.w).toBe(PART_MIN_SIZE);
    expect(tiny.h).toBe(PART_MIN_SIZE);
    const huge = resizePart(p, 'nw', { x: -50, y: -50 });
    expect(huge.w).toBe(PART_MAX_SIZE);
    expect(huge.h).toBe(PART_MAX_SIZE);
    expect(corner(tiny, -1, -1).x).toBeCloseTo(corner(p, -1, -1).x);
    expect(corner(huge, 1, 1).y).toBeCloseTo(corner(p, 1, 1).y);
  });

  it('[REQ-PRT-11] a cannon never gets shorter than it is tall: squashing it stops at a square', () => {
    const p = force('cannon', 5, 5, 0.4); // 1.2 x 0.5
    const local = (x: number, y: number) => ({ x: Math.cos(0.4) * x - Math.sin(0.4) * y, y: Math.sin(0.4) * x + Math.cos(0.4) * y });
    const narrow = resizePart(p, 'se', local(-0.9, 0.6)); // asks for w 0.3, h 1.1
    expect(narrow.w).toBeCloseTo(0.3);
    expect(narrow.h).toBeCloseTo(0.3);
    expect(corner(narrow, -1, -1).x).toBeCloseTo(corner(p, -1, -1).x);
    expect(corner(narrow, -1, -1).y).toBeCloseTo(corner(p, -1, -1).y);
    const tall = resizePart(p, 'nw', local(0, -1.5)); // asks for h 2.0 with w 1.2
    expect(tall.w).toBeCloseTo(1.2);
    expect(tall.h).toBeCloseTo(1.2);
    expect(corner(tall, 1, 1).x).toBeCloseTo(corner(p, 1, 1).x);
    expect(corner(tall, 1, 1).y).toBeCloseTo(corner(p, 1, 1).y);
    // Other parts may be taller than long.
    const post = resizePart(fixed('rect', 5, 5, 2, 0.25), 'se', { x: -1.5, y: 1 });
    expect(post.w).toBeCloseTo(0.5);
    expect(post.h).toBeCloseTo(1.25);
  });

  it('[REQ-PRT-11] nails keep their relative spot on the part', () => {
    const p = free('rect', 10, 10, 2, 1, 0, [{ x: 0.5, y: -0.25 }, { x: -0.8, y: 0.4 }]);
    const r = resizePart(p, 'se', { x: 2, y: 1 }) as ShapePart; // w 2 → 4, h 1 → 2
    expect(r.nails).toEqual([{ x: 1, y: -0.5 }, { x: -1.6, y: 0.8 }]);
    expect(p.nails).toEqual([{ x: 0.5, y: -0.25 }, { x: -0.8, y: 0.4 }]); // the original is unchanged
  });
});

describe('rotatePart', () => {
  it('[REQ-PRT-11] the angle grows by how far the finger turned around the centre', () => {
    const p = fixed('rect', 10, 10, 2, 1, 0.2);
    // From straight above the centre to straight right of it: a quarter turn clockwise (y is down).
    const r = rotatePart(p, { x: 10, y: 8 }, { x: 12, y: 10 });
    expect(r.angle).toBeCloseTo(0.2 + Math.PI / 2);
    expect({ x: r.x, y: r.y, w: r.w, h: r.h }).toEqual({ x: 10, y: 10, w: 2, h: 1 });
  });

  it('[REQ-PRT-11] the angle stays within one turn when the finger crosses the left of the centre', () => {
    const p = fixed('rect', 10, 10, 2, 1, 3);
    const r = rotatePart(p, { x: 8, y: 9.9 }, { x: 8, y: 10.1 }); // a small anticlockwise move across ±π
    expect(r.angle).toBeGreaterThan(-Math.PI);
    expect(r.angle).toBeLessThanOrEqual(Math.PI);
    expect(Math.cos(r.angle)).toBeCloseTo(Math.cos(3 - 0.1), 2);
    expect(Math.sin(r.angle)).toBeCloseTo(Math.sin(3 - 0.1), 2);
  });
});

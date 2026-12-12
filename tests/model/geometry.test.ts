import { describe, expect, it } from 'vitest';
import { ELLIPSE_SEGMENTS } from '../../src/config';
import {
  localToWorld,
  partAabb,
  partOutline,
  pointInPart,
  topmostPartAt,
  worldToLocal,
} from '../../src/model/geometry';
import { fixed, force, free } from '../helpers/courses';

describe('pose transforms', () => {
  it('rotating +90° maps local +x to world +y (y-down, clockwise)', () => {
    const w = localToWorld({ x: 2, y: 3, angle: Math.PI / 2 }, { x: 1, y: 0 });
    expect(w.x).toBeCloseTo(2);
    expect(w.y).toBeCloseTo(4);
    const back = worldToLocal({ x: 2, y: 3, angle: Math.PI / 2 }, w);
    expect(back.x).toBeCloseTo(1);
    expect(back.y).toBeCloseTo(0);
  });

  it('worldToLocal inverts localToWorld for an arbitrary pose', () => {
    const pose = { x: -1.5, y: 7, angle: 2.2 };
    const p = { x: 0.3, y: -0.8 };
    const back = worldToLocal(pose, localToWorld(pose, p));
    expect(back.x).toBeCloseTo(p.x);
    expect(back.y).toBeCloseTo(p.y);
  });
});

describe('partOutline', () => {
  it('[REQ-PRT-02][REQ-PRT-03] triangle apex points up', () => {
    expect(partOutline(fixed('triangle', 0, 0, 1, 0.8))).toEqual([
      { x: 0, y: -0.4 },
      { x: 0.5, y: 0.4 },
      { x: -0.5, y: 0.4 },
    ]);
  });

  it('[REQ-PRT-02] a rect is its four corners around the center', () => {
    const o = partOutline(fixed('rect', 5, 5, 2, 0.5));
    expect(o).toHaveLength(4);
    expect(Math.min(...o.map((p) => p.x))).toBeCloseTo(-1);
    expect(Math.max(...o.map((p) => p.x))).toBeCloseTo(1);
    expect(Math.min(...o.map((p) => p.y))).toBeCloseTo(-0.25);
    expect(Math.max(...o.map((p) => p.y))).toBeCloseTo(0.25);
  });

  it('[REQ-PRT-11] a circle is ELLIPSE_SEGMENTS evenly spaced points starting at angle 0', () => {
    const o = partOutline(free('circle', 0, 0, 1, 0.5));
    expect(o).toHaveLength(ELLIPSE_SEGMENTS);
    expect(o[0].x).toBeCloseTo(0.5);
    expect(o[0].y).toBeCloseTo(0);
    const quarter = ELLIPSE_SEGMENTS / 4;
    expect(o[quarter].x).toBeCloseTo(0);
    expect(o[quarter].y).toBeCloseTo(0.25);
    for (const p of o) expect((p.x / 0.5) ** 2 + (p.y / 0.25) ** 2).toBeCloseTo(1);
  });

  it('force parts and markers use their body rect', () => {
    for (const part of [force('fan', 0, 0), force('spring', 0, 0), force('cannon', 0, 0)]) {
      const o = partOutline(part);
      expect(o).toHaveLength(4);
      expect(Math.max(...o.map((p) => p.x))).toBeCloseTo(part.w / 2);
      expect(Math.max(...o.map((p) => p.y))).toBeCloseTo(part.h / 2);
    }
    const start = { id: 's', kind: 'start' as const, x: 4.5, y: 2, angle: 0, w: 4.8, h: 0.8 };
    expect(partOutline(start)).toHaveLength(4);
    const goal = { id: 'g', kind: 'goal' as const, x: 4.5, y: 88, angle: 0, w: 3, h: 0.6 };
    expect(Math.max(...partOutline(goal).map((p) => p.x))).toBeCloseTo(1.5);
  });
});

describe('partAabb', () => {
  it('partAabb of a rect rotated 90° swaps its extents', () => {
    const a = partAabb(fixed('rect', 4, 4, 2, 0.2, Math.PI / 2));
    expect(a.maxX - a.minX).toBeCloseTo(0.2);
    expect(a.maxY - a.minY).toBeCloseTo(2);
    expect((a.minX + a.maxX) / 2).toBeCloseTo(4);
    expect((a.minY + a.maxY) / 2).toBeCloseTo(4);
  });

  it('partAabb of an unrotated triangle is its bounding box around the center', () => {
    const a = partAabb(fixed('triangle', 3, 6, 1, 0.8));
    expect(a.minX).toBeCloseTo(2.5);
    expect(a.maxX).toBeCloseTo(3.5);
    expect(a.minY).toBeCloseTo(5.6);
    expect(a.maxY).toBeCloseTo(6.4);
  });
});

describe('pointInPart', () => {
  it('[AG-01] a thin domino can be hit within the tolerance', () => {
    const d = free('rect', 5, 5, 0.15, 1.2);
    expect(pointInPart(d, { x: 5.25, y: 5 }, 0.23)).toBe(true);
    expect(pointInPart(d, { x: 5.25, y: 5 }, 0)).toBe(false);
  });

  it('[AG-01] a point inside the part is hit even with zero tolerance', () => {
    const d = free('rect', 5, 5, 0.15, 1.2);
    expect(pointInPart(d, { x: 5, y: 5 }, 0)).toBe(true);
    expect(pointInPart(d, { x: 5.07, y: 5.59 }, 0)).toBe(true);
  });

  it('[AG-01] the tolerance applies in the part-local frame of a rotated part', () => {
    const d = free('rect', 5, 5, 0.15, 1.2, Math.PI / 2); // lies flat: 1.2 wide, 0.15 tall
    expect(pointInPart(d, { x: 5, y: 5.25 }, 0.23)).toBe(true);
    expect(pointInPart(d, { x: 5, y: 5.25 }, 0.1)).toBe(false);
    expect(pointInPart(d, { x: 5.25, y: 5 }, 0)).toBe(true); // along the long axis
  });

  it('[AG-01] a point beyond the tolerance from a corner is a miss', () => {
    const r = fixed('rect', 0, 0, 2, 2);
    expect(pointInPart(r, { x: 1.2, y: 1.2 }, 0.3)).toBe(true); // dist ≈ 0.283
    expect(pointInPart(r, { x: 1.3, y: 1.3 }, 0.3)).toBe(false); // dist ≈ 0.424
  });

  it('[REQ-PRT-02] a triangle contains its interior but not the empty upper corner beside the apex', () => {
    const t = fixed('triangle', 0, 0, 2, 2);
    expect(pointInPart(t, { x: 0, y: 0.5 }, 0)).toBe(true);
    expect(pointInPart(t, { x: 0.9, y: -0.9 }, 0)).toBe(false);
  });

  it('[REQ-PRT-11] an ellipse hits along its long axis but not past its short axis', () => {
    const e = free('circle', 0, 0, 2, 0.5);
    expect(pointInPart(e, { x: 0.9, y: 0 }, 0)).toBe(true);
    expect(pointInPart(e, { x: 0, y: 0.4 }, 0)).toBe(false);
  });
});

describe('topmostPartAt', () => {
  it('topmostPartAt prefers the part drawn last', () => {
    const a = fixed('rect', 4, 4, 2, 2, 0, 'a');
    const b = fixed('rect', 4, 4, 1, 1, 0, 'b');
    expect(topmostPartAt([a, b], { x: 4, y: 4 }, 0)!.id).toBe('b');
  });

  it('topmostPartAt falls through to a lower part when the upper one is missed', () => {
    const a = fixed('rect', 4, 4, 2, 2, 0, 'a');
    const b = fixed('rect', 4, 4, 0.2, 0.2, 0, 'b');
    expect(topmostPartAt([a, b], { x: 4.8, y: 4 }, 0)!.id).toBe('a');
  });

  it('topmostPartAt returns undefined when nothing is hit', () => {
    expect(topmostPartAt([fixed('rect', 4, 4, 1, 1)], { x: 0, y: 0 }, 0.1)).toBeUndefined();
    expect(topmostPartAt([], { x: 0, y: 0 }, 0.1)).toBeUndefined();
  });
});

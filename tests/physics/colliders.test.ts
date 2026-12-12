import { describe, expect, it } from 'vitest';
import { colliderSpec } from '../../src/physics/colliders';
import { fixed, force, free } from '../helpers/courses';

describe('colliderSpec', () => {
  it('[REQ-PRT-11] a circle with w≠h becomes a 32-point ellipse, w=h stays a ball', () => {
    const s = colliderSpec(free('circle', 0, 0, 1, 0.5));
    expect(s.type).toBe('convex');
    if (s.type === 'convex') {
      expect(s.points).toHaveLength(32);
      expect(Math.max(...s.points.map((p) => p.x))).toBeCloseTo(0.5);
      expect(Math.max(...s.points.map((p) => p.y))).toBeCloseTo(0.25);
    }
    expect(colliderSpec(free('circle', 0, 0, 0.6, 0.6))).toEqual({ type: 'ball', r: 0.3 });
  });

  it('[REQ-PRT-11] a circle that differs from a true circle by more than 1e-9 is an ellipse', () => {
    expect(colliderSpec(free('circle', 0, 0, 0.6, 0.6 + 1e-6)).type).toBe('convex');
    expect(colliderSpec(free('circle', 0, 0, 0.6, 0.6 + 1e-12)).type).toBe('ball');
  });

  it('rects and force parts are cuboids', () => {
    expect(colliderSpec(fixed('rect', 0, 0, 2, 0.25))).toEqual({ type: 'cuboid', hx: 1, hy: 0.125 });
    expect(colliderSpec(force('fan', 0, 0))).toEqual({ type: 'cuboid', hx: 0.3, hy: 0.5 });
  });

  it('spring, cannon, start and goal bodies are cuboids', () => {
    expect(colliderSpec(force('spring', 0, 0))).toEqual({ type: 'cuboid', hx: 0.4, hy: 0.25 });
    expect(colliderSpec(force('cannon', 0, 0))).toEqual({ type: 'cuboid', hx: 0.6, hy: 0.25 });
    expect(colliderSpec({ id: 's', kind: 'start', x: 4.5, y: 2, angle: 0, w: 4.8, h: 0.8 })).toEqual({
      type: 'cuboid', hx: 2.4, hy: 0.4,
    });
    expect(colliderSpec({ id: 'g', kind: 'goal', x: 4.5, y: 88, angle: 0, w: 3, h: 0.6 })).toEqual({
      type: 'cuboid', hx: 1.5, hy: 0.3,
    });
  });

  it('[REQ-PRT-02][REQ-PRT-03] a triangle is a convex hull of its apex-up outline', () => {
    expect(colliderSpec(fixed('triangle', 0, 0, 1, 0.8))).toEqual({
      type: 'convex',
      points: [{ x: 0, y: -0.4 }, { x: 0.5, y: 0.4 }, { x: -0.5, y: 0.4 }],
    });
  });
});

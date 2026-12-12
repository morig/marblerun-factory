import { BALL_EPSILON } from '../config';
import { partOutline } from '../model/geometry';
import type { Part, Vec2 } from '../model/types';

/** Rapier に依存しない当たり形状の記述。物理とクエリの両方が使う。 */
export type ColliderSpec =
  | { type: 'cuboid'; hx: number; hy: number }
  | { type: 'ball'; r: number }
  | { type: 'convex'; points: Vec2[] };

export function colliderSpec(part: Part): ColliderSpec {
  if (part.kind === 'shape') {
    if (part.shape === 'triangle') return { type: 'convex', points: partOutline(part) };
    if (part.shape === 'circle') {
      if (Math.abs(part.w - part.h) < BALL_EPSILON) return { type: 'ball', r: part.w / 2 };
      return { type: 'convex', points: partOutline(part) };
    }
  }
  return { type: 'cuboid', hx: part.w / 2, hy: part.h / 2 };
}

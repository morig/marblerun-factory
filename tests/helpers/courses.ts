// Test-only builders for courses and parts (shared by many later tasks).
import { DEFAULT_SIZES } from '../../src/config';
import type {
  Course,
  ForceKind,
  ForcePart,
  MarkerPart,
  Part,
  ShapeKind,
  ShapePart,
  Vec2,
} from '../../src/model/types';

/** The small test world: 9u wide, start at (4.5, 2). The real world is 160u x 180u (config.ts); tests use this one to stay short and fast. */
export const TEST_WIDTH = 9;
export const TEST_START: Vec2 = { x: 4.5, y: 2 };

export function fixed(
  shape: ShapeKind, x: number, y: number, w: number, h: number, angle = 0, id: string = crypto.randomUUID(),
): ShapePart {
  return { id, kind: 'shape', shape, mobility: 'fixed', x, y, w, h, angle, nails: [] };
}

export function free(
  shape: ShapeKind, x: number, y: number, w: number, h: number, angle = 0, nails: Vec2[] = [],
  id: string = crypto.randomUUID(),
): ShapePart {
  return { id, kind: 'shape', shape, mobility: 'free', x, y, w, h, angle, nails };
}

export function force(
  kind: ForceKind, x: number, y: number, angle = 0, id: string = crypto.randomUUID(),
): ForcePart {
  return { id, kind, x, y, angle, ...DEFAULT_SIZES[kind] };
}

/** テスト用の世界（幅 TEST_WIDTH）いっぱいの床。中心 y、厚さ 0.2。 */
export function floor(y: number, id?: string): ShapePart {
  return fixed('rect', TEST_WIDTH / 2, y, TEST_WIDTH, 0.2, 0, id);
}

/** ドミノ（倒れる自由な 0.15 x 1.2 の長方形）。底が床の上面（floorY − 0.1）に接する位置に置く。 */
export function domino(x: number, floorY: number, angle = 0, id?: string): ShapePart {
  const w = 0.15;
  const h = 1.2;
  return free('rect', x, floorY - 0.1 - h / 2, w, h, angle, [], id);
}

/** コースを直接組み立てる。start / goal は null で省略できる。 */
export function course(
  parts: Part[],
  opts: {
    width?: number;
    height?: number;
    start?: Vec2 | null;
    goal?: Vec2 | null;
    goalSize?: { w: number; h: number };
  } = {},
): Course {
  const height = opts.height ?? 36;
  const start = opts.start === undefined ? TEST_START : opts.start;
  const goal = opts.goal === undefined ? { x: TEST_START.x, y: height - 2 } : opts.goal;
  const all: Part[] = [...parts];
  if (start) {
    const m: MarkerPart = { id: crypto.randomUUID(), kind: 'start', x: start.x, y: start.y, angle: 0, ...DEFAULT_SIZES.start };
    all.push(m);
  }
  if (goal) {
    const m: MarkerPart = {
      id: crypto.randomUUID(), kind: 'goal', x: goal.x, y: goal.y, angle: 0,
      ...(opts.goalSize ?? DEFAULT_SIZES.goal),
    };
    all.push(m);
  }
  return {
    schemaVersion: 1,
    id: crypto.randomUUID(),
    seq: 1,
    width: opts.width ?? TEST_WIDTH,
    height,
    parts: all,
    createdAt: 0,
    updatedAt: 0,
  };
}

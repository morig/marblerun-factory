import {
  COURSE_WIDTH,
  DEFAULT_SIZES,
  GOAL_INSET,
  INITIAL_SCREENS,
  MAX_SCREENS,
  PART_MAX_SIZE,
  PART_MIN_SIZE,
  SCREEN_HEIGHT,
  START_POS,
} from '../config';
import type {
  Course,
  ForceKind,
  MarkerPart,
  Mobility,
  Part,
  PartTemplate,
  ShapeKind,
  ShapePart,
  Vec2,
} from './types';

/** コースを新規作成する。スタートとゴールが入った高さ 5 画面分のコース。 */
export function createCourse(seq: number, opts: { id?: string; now?: number } = {}): Course {
  const now = opts.now ?? Date.now();
  const height = INITIAL_SCREENS * SCREEN_HEIGHT;
  const start: MarkerPart = { id: crypto.randomUUID(), kind: 'start', ...START_POS, angle: 0, ...DEFAULT_SIZES.start };
  const goal: MarkerPart = {
    id: crypto.randomUUID(),
    kind: 'goal',
    x: START_POS.x,
    y: height - GOAL_INSET,
    angle: 0,
    ...DEFAULT_SIZES.goal,
  };
  return {
    schemaVersion: 1,
    id: opts.id ?? crypto.randomUUID(),
    seq,
    width: COURSE_WIDTH,
    height,
    parts: [start, goal],
    createdAt: now,
    updatedAt: now,
  };
}

/** テンプレートから部品を作る。大きさは既定値、角度 0、くぎなし。 */
export function createPart(template: PartTemplate, at: Vec2, id: string = crypto.randomUUID()): Part {
  const pose = { id, x: at.x, y: at.y, angle: 0 };
  if (template.kind === 'shape') {
    return {
      ...pose,
      kind: 'shape',
      shape: template.shape,
      mobility: template.mobility,
      nails: [],
      ...DEFAULT_SIZES[template.shape],
    };
  }
  return { ...pose, kind: template.kind, ...DEFAULT_SIZES[template.kind] };
}

/** 画面1枚分のばす。上限なら null。 */
export function extendCourse(course: Course, now?: number): Course | null {
  if (course.height >= MAX_SCREENS * SCREEN_HEIGHT) return null;
  return { ...course, height: course.height + SCREEN_HEIGHT, updatedAt: now ?? Date.now() };
}

export function clampSize(v: number): number {
  return Math.min(PART_MAX_SIZE, Math.max(PART_MIN_SIZE, v));
}

/** 自由部品（動く形）かどうか。 */
export function isFree(part: Part): boolean {
  return part.kind === 'shape' && part.mobility === 'free';
}

export function findPart(course: Course, id: string): Part | undefined {
  return course.parts.find((p) => p.id === id);
}

export class CourseParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CourseParseError';
  }
}

const SHAPES: readonly ShapeKind[] = ['rect', 'circle', 'triangle'];
const MOBILITIES: readonly Mobility[] = ['fixed', 'free'];
const FORCES: readonly ForceKind[] = ['spring', 'cannon', 'fan'];

type Raw = Record<string, unknown>;

function fail(path: string, expected: string): never {
  throw new CourseParseError(`${path}: expected ${expected}`);
}

function asObject(v: unknown, path: string): Raw {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) fail(path, 'object');
  return v as Raw;
}

function asNumber(v: unknown, path: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) fail(path, 'finite number');
  return v;
}

function asString(v: unknown, path: string): string {
  if (typeof v !== 'string') fail(path, 'string');
  return v;
}

function asEnum<T extends string>(v: unknown, allowed: readonly T[], path: string): T {
  if (typeof v !== 'string' || !(allowed as readonly string[]).includes(v)) {
    fail(path, `one of ${allowed.join(', ')}`);
  }
  return v as T;
}

function parseVec2(v: unknown, path: string): Vec2 {
  const o = asObject(v, path);
  return { x: asNumber(o.x, `${path}.x`), y: asNumber(o.y, `${path}.y`) };
}

function parsePart(v: unknown, path: string): Part {
  const o = asObject(v, path);
  const common = {
    id: asString(o.id, `${path}.id`),
    x: asNumber(o.x, `${path}.x`),
    y: asNumber(o.y, `${path}.y`),
    angle: asNumber(o.angle, `${path}.angle`),
    w: asNumber(o.w, `${path}.w`),
    h: asNumber(o.h, `${path}.h`),
  };
  const kind = asEnum(o.kind, ['shape', ...FORCES, 'start', 'goal'] as const, `${path}.kind`);
  if (kind === 'shape') {
    if (!Array.isArray(o.nails)) fail(`${path}.nails`, 'array');
    const part: ShapePart = {
      ...common,
      kind,
      shape: asEnum(o.shape, SHAPES, `${path}.shape`),
      mobility: asEnum(o.mobility, MOBILITIES, `${path}.mobility`),
      nails: o.nails.map((n, i) => parseVec2(n, `${path}.nails[${i}]`)),
    };
    return part;
  }
  return { ...common, kind };
}

/** 保存データなど未検証の値を Course として検証する。不正なら CourseParseError。 */
export function parseCourse(data: unknown): Course {
  const o = asObject(data, 'course');
  if (o.schemaVersion !== 1) fail('course.schemaVersion', '1');
  if (!Array.isArray(o.parts)) fail('course.parts', 'array');
  return {
    schemaVersion: 1,
    id: asString(o.id, 'course.id'),
    seq: asNumber(o.seq, 'course.seq'),
    width: asNumber(o.width, 'course.width'),
    height: asNumber(o.height, 'course.height'),
    parts: o.parts.map((p, i) => parsePart(p, `course.parts[${i}]`)),
    createdAt: asNumber(o.createdAt, 'course.createdAt'),
    updatedAt: asNumber(o.updatedAt, 'course.updatedAt'),
  };
}

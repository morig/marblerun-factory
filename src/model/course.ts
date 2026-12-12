import {
  DEFAULT_SIZES,
  GOAL_DROP,
  PART_MAX_SIZE,
  PART_MIN_SIZE,
  START_POS,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from '../config';
import { partAabb, type Aabb } from './geometry';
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

/** コースを新規作成する。広さは固定（WORLD_WIDTH × WORLD_HEIGHT）で、上部中央のスタートと、その画面2枚分下のゴールが入る。 */
export function createCourse(seq: number, opts: { id?: string; now?: number } = {}): Course {
  const now = opts.now ?? Date.now();
  const start: MarkerPart = { id: crypto.randomUUID(), kind: 'start', ...START_POS, angle: 0, ...DEFAULT_SIZES.start };
  const goal: MarkerPart = {
    id: crypto.randomUUID(),
    kind: 'goal',
    x: START_POS.x,
    y: START_POS.y + GOAL_DROP,
    angle: 0,
    ...DEFAULT_SIZES.goal,
  };
  return {
    schemaVersion: 1,
    id: opts.id ?? crypto.randomUUID(),
    seq,
    width: WORLD_WIDTH,
    height: WORLD_HEIGHT,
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

/** 全部品（スタート・ゴールを含む）の外接する箱。部品が1つもなければ、スタート位置にある大きさ 0 の箱。 */
export function courseBounds(course: Course): Aabb {
  if (course.parts.length === 0) return { minX: START_POS.x, minY: START_POS.y, maxX: START_POS.x, maxY: START_POS.y };
  return course.parts.map(partAabb).reduce((u, b) => ({
    minX: Math.min(u.minX, b.minX),
    minY: Math.min(u.minY, b.minY),
    maxX: Math.max(u.maxX, b.maxX),
    maxY: Math.max(u.maxY, b.maxY),
  }));
}

/** 一番下の部品の下端。落ちた物を失格・削除にする基準（REQ-RAC-06, REQ-PRT-13）。 */
export function courseBottom(course: Course): number {
  return courseBounds(course).maxY;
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

function asPositive(v: unknown, path: string): number {
  const n = asNumber(v, path);
  if (n <= 0) fail(path, 'number greater than 0');
  return n;
}

function asPartSize(v: unknown, path: string): number {
  const n = asNumber(v, path);
  if (n < PART_MIN_SIZE || n > PART_MAX_SIZE) fail(path, `number from ${PART_MIN_SIZE} to ${PART_MAX_SIZE}`);
  return n;
}

function parsePart(v: unknown, path: string): Part {
  const o = asObject(v, path);
  const kind = asEnum(o.kind, ['shape', ...FORCES, 'start', 'goal'] as const, `${path}.kind`);
  const asSize = kind === 'start' || kind === 'goal' ? asPositive : asPartSize;
  const common = {
    id: asString(o.id, `${path}.id`),
    x: asNumber(o.x, `${path}.x`),
    y: asNumber(o.y, `${path}.y`),
    angle: asNumber(o.angle, `${path}.angle`),
    w: asSize(o.w, `${path}.w`),
    h: asSize(o.h, `${path}.h`),
  };
  if (kind === 'shape') {
    if (!Array.isArray(o.nails)) fail(`${path}.nails`, 'array');
    const mobility = asEnum(o.mobility, MOBILITIES, `${path}.mobility`);
    if (mobility !== 'free' && o.nails.length > 0) fail(`${path}.nails`, 'empty (only free shapes have nails)');
    const part: ShapePart = {
      ...common,
      kind,
      shape: asEnum(o.shape, SHAPES, `${path}.shape`),
      mobility,
      nails: o.nails.map((n, i) => parseVec2(n, `${path}.nails[${i}]`)),
    };
    return part;
  }
  if (Array.isArray(o.nails) && o.nails.length > 0) fail(`${path}.nails`, 'empty (only free shapes have nails)');
  return { ...common, kind };
}

function checkParts(parts: readonly Part[]): void {
  const ids = new Set<string>();
  for (const p of parts) {
    if (ids.has(p.id)) fail('course.parts', `unique part ids (duplicate "${p.id}")`);
    ids.add(p.id);
  }
  for (const marker of ['start', 'goal'] as const) {
    if (parts.filter((p) => p.kind === marker).length > 1) fail('course.parts', `at most one ${marker} marker`);
  }
}

/** 保存データなど未検証の値を Course として検証する。不正なら CourseParseError。 */
export function parseCourse(data: unknown): Course {
  const o = asObject(data, 'course');
  if (o.schemaVersion !== 1) fail('course.schemaVersion', '1');
  if (!Array.isArray(o.parts)) fail('course.parts', 'array');
  const parts = o.parts.map((p, i) => parsePart(p, `course.parts[${i}]`));
  checkParts(parts);
  return {
    schemaVersion: 1,
    id: asString(o.id, 'course.id'),
    seq: asNumber(o.seq, 'course.seq'),
    width: asPositive(o.width, 'course.width'),
    height: asPositive(o.height, 'course.height'),
    parts,
    createdAt: asNumber(o.createdAt, 'course.createdAt'),
    updatedAt: asNumber(o.updatedAt, 'course.updatedAt'),
  };
}

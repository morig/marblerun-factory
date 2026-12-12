import { describe, expect, it } from 'vitest';
import { MARBLE_COLORS, MARBLE_COUNT, PART_MAX_SIZE, PART_MIN_SIZE, START_POS } from '../../src/config';
import {
  CourseParseError,
  clampSize,
  courseBottom,
  courseBounds,
  createCourse,
  createPart,
  isFree,
  parseCourse,
} from '../../src/model/course';
import type { Part } from '../../src/model/types';
import { course, fixed, free } from '../helpers/courses';

describe('course model', () => {
  it('[REQ-CRS-02][REQ-PRT-09][REQ-PRT-10] a new course is a 160×180 world with the start at the top centre and the goal two screens below', () => {
    const c = createCourse(1);
    expect([c.width, c.height]).toEqual([160, 180]);
    expect(c.parts.find(p => p.kind === 'start')).toMatchObject({ x: 80, y: 3 });
    expect(c.parts.find(p => p.kind === 'goal')).toMatchObject({ x: 80, y: 21 });
  });

  it('[REQ-PRT-09][REQ-PRT-10] a new course has exactly one start and one goal and schema version 1', () => {
    const c = createCourse(1);
    expect(c.parts.filter((p) => p.kind === 'start')).toHaveLength(1);
    expect(c.parts.filter((p) => p.kind === 'goal')).toHaveLength(1);
    expect(c.schemaVersion).toBe(1);
  });

  it('[REQ-RAC-06][REQ-PRT-13] courseBottom is the lowest edge of any part', () => {
    const c = course([fixed('rect', 4.5, 10, 2, 0.2), fixed('rect', 2, 20, 1, 1, Math.PI / 4)], { goal: { x: 4.5, y: 12 } });
    expect(courseBottom(c)).toBeCloseTo(20 + Math.SQRT1_2, 6);
  });

  it('[REQ-CRS-02] courseBounds is the union of every part box, markers included', () => {
    const c = course([fixed('rect', 10, 20, 2, 1, 0, 'a'), fixed('rect', -3, 5, 4, 2, 0, 'b')], { start: { x: 4.5, y: 2 }, goal: { x: 7, y: 12 }, goalSize: { w: 2, h: 1 } });
    // a: x 9..11, y 19.5..20.5   b: x -5..-1, y 4..6   start (4.8 x 0.8): y 1.6..2.4   goal: x 6..8, y 11.5..12.5
    const b = courseBounds(c);
    expect([b.minX, b.maxX, b.maxY]).toEqual([-5, 11, 20.5]);
    expect(b.minY).toBeCloseTo(1.6, 9);
    const fresh = courseBounds(createCourse(1)); // start (4.8 x 0.8) at (80, 3), goal (3 x 0.6) at (80, 21)
    expect(fresh.minY).toBeCloseTo(2.6, 9); expect(fresh.maxY).toBeCloseTo(21.3, 9);
    expect(fresh.minX).toBeCloseTo(77.6, 9); expect(fresh.maxX).toBeCloseTo(82.4, 9);
  });

  it('[REQ-CRS-02][REQ-RAC-06] a course with no parts has a zero-size box at the start position, so its bottom is the start y', () => {
    const c = course([], { start: null, goal: null });
    expect(courseBounds(c)).toEqual({ minX: START_POS.x, minY: START_POS.y, maxX: START_POS.x, maxY: START_POS.y });
    expect(courseBottom(c)).toBe(START_POS.y);
  });

  it('[REQ-PRT-11] sizes are clamped to 0.2..9', () => {
    expect(clampSize(0.05)).toBe(0.2);
    expect(clampSize(12)).toBe(9);
    expect(clampSize(1.5)).toBe(1.5);
  });

  it('[REQ-PRT-01] createPart takes mobility from the template and free parts start without nails', () => {
    const p = createPart({ kind: 'shape', shape: 'rect', mobility: 'free' }, { x: 1, y: 2 });
    expect(p).toMatchObject({ kind: 'shape', mobility: 'free', nails: [], x: 1, y: 2, w: 2, h: 0.25, angle: 0 });
    expect(isFree(p)).toBe(true);
    expect(isFree(createPart({ kind: 'spring' }, { x: 1, y: 2 }))).toBe(false);
  });

  it('[REQ-TEC-08] parseCourse round-trips JSON and rejects other schema versions', () => {
    const c = createCourse(3);
    expect(parseCourse(JSON.parse(JSON.stringify(c)))).toEqual(c);
    expect(() => parseCourse({ ...c, schemaVersion: 2 })).toThrow(CourseParseError);
    expect(() => parseCourse({})).toThrow(CourseParseError);
    expect(() => parseCourse({ ...c, parts: [{ kind: 'shape', shape: 'hexagon' }] })).toThrow(CourseParseError);
  });

  it('[REQ-RAC-01] there are eight distinct marble colors', () => {
    expect(new Set(MARBLE_COLORS).size).toBe(MARBLE_COUNT);
  });
});

describe('parseCourse validation', () => {
  it('[REQ-TEC-08] rejects non-finite numbers, wrong types and unknown enum values', () => {
    const c = createCourse(1);
    const part = c.parts[0];
    expect(() => parseCourse(null)).toThrow(CourseParseError);
    expect(() => parseCourse({ ...c, height: Number.NaN })).toThrow(CourseParseError);
    expect(() => parseCourse({ ...c, id: 5 })).toThrow(CourseParseError);
    expect(() => parseCourse({ ...c, parts: 'x' })).toThrow(CourseParseError);
    expect(() => parseCourse({ ...c, parts: [{ ...part, x: Number.POSITIVE_INFINITY }] })).toThrow(CourseParseError);
    expect(() => parseCourse({ ...c, parts: [{ ...part, kind: 'wall' }] })).toThrow(CourseParseError);
    const shape = createPart({ kind: 'shape', shape: 'rect', mobility: 'free' }, { x: 1, y: 1 });
    expect(() => parseCourse({ ...c, parts: [{ ...shape, mobility: 'floating' }] })).toThrow(CourseParseError);
    expect(() => parseCourse({ ...c, parts: [{ ...shape, nails: [{ x: 1 }] }] })).toThrow(CourseParseError);
    expect(() => parseCourse({ ...c, parts: [{ ...shape, nails: 'none' }] })).toThrow(CourseParseError);
  });

  it('[REQ-TEC-08] round-trips every part kind including nails', () => {
    const c = createCourse(2);
    const parts: Part[] = [
      free('triangle', 2, 5, 1, 0.8, 0, [{ x: 0.1, y: -0.2 }], 'a'),
      createPart({ kind: 'shape', shape: 'circle', mobility: 'fixed' }, { x: 3, y: 6 }, 'b'),
      createPart({ kind: 'spring' }, { x: 4, y: 7 }, 'c'),
      createPart({ kind: 'cannon' }, { x: 5, y: 8 }, 'd'),
      createPart({ kind: 'fan' }, { x: 6, y: 9 }, 'e'),
    ];
    const withParts = { ...c, parts: [...c.parts, ...parts] };
    expect(parseCourse(JSON.parse(JSON.stringify(withParts)))).toEqual(withParts);
  });
});

describe('parseCourse range checks', () => {
  const base = createCourse(1);
  const withPart = (part: Part): unknown => ({ ...base, parts: [...base.parts, part] });
  const rect = (over: Partial<Part> = {}): Part =>
    ({ ...createPart({ kind: 'shape', shape: 'rect', mobility: 'fixed' }, { x: 1, y: 1 }, 'r'), ...over }) as Part;

  it('[REQ-TEC-08] accepts parts exactly at the size limits', () => {
    expect(() => parseCourse(withPart(rect({ w: PART_MIN_SIZE, h: PART_MAX_SIZE })))).not.toThrow();
    const fan = createPart({ kind: 'fan' }, { x: 1, y: 1 }, 'f');
    expect(() => parseCourse(withPart({ ...fan, w: PART_MAX_SIZE, h: PART_MIN_SIZE }))).not.toThrow();
  });

  it('[REQ-TEC-08] rejects a course whose width or height is not positive', () => {
    expect(() => parseCourse({ ...base, width: 0 })).toThrow(CourseParseError);
    expect(() => parseCourse({ ...base, height: -1 })).toThrow(CourseParseError);
  });

  it('[REQ-TEC-08][REQ-PRT-11] rejects shape and force parts whose size is outside the allowed range', () => {
    expect(() => parseCourse(withPart(rect({ w: PART_MIN_SIZE / 2 })))).toThrow(CourseParseError);
    expect(() => parseCourse(withPart(rect({ h: PART_MAX_SIZE + 1 })))).toThrow(CourseParseError);
    const cannon = createPart({ kind: 'cannon' }, { x: 1, y: 1 }, 'c');
    expect(() => parseCourse(withPart({ ...cannon, w: 0 }))).toThrow(CourseParseError);
    expect(() => parseCourse(withPart({ ...cannon, h: PART_MAX_SIZE * 2 }))).toThrow(CourseParseError);
  });

  it('[REQ-TEC-08] rejects start and goal markers whose size is not positive', () => {
    const [start, goal] = base.parts;
    expect(() => parseCourse({ ...base, parts: [{ ...start, w: 0 }, goal] })).toThrow(CourseParseError);
    expect(() => parseCourse({ ...base, parts: [start, { ...goal, h: -0.5 }] })).toThrow(CourseParseError);
  });

  it('[REQ-TEC-08] rejects duplicate part ids', () => {
    expect(() => parseCourse(withPart(rect({ id: base.parts[0].id })))).toThrow(CourseParseError);
    expect(() => parseCourse({ ...base, parts: [...base.parts, rect({ id: 'dup' }), rect({ id: 'dup' })] })).toThrow(CourseParseError);
  });

  it('[REQ-TEC-08][REQ-PRT-09][REQ-PRT-10] rejects more than one start or more than one goal', () => {
    const [start, goal] = base.parts;
    expect(() => parseCourse(withPart({ ...start, id: 'start2' }))).toThrow(CourseParseError);
    expect(() => parseCourse(withPart({ ...goal, id: 'goal2' }))).toThrow(CourseParseError);
    expect(() => parseCourse({ ...base, parts: [start] })).not.toThrow();
  });

  it('[REQ-TEC-08] rejects nails on anything that is not a free shape, but allows an empty list', () => {
    const nail = [{ x: 0, y: 0 }];
    expect(() => parseCourse(withPart(rect({ nails: nail } as Partial<Part>)))).toThrow(CourseParseError);
    const spring = createPart({ kind: 'spring' }, { x: 1, y: 1 }, 's');
    expect(() => parseCourse(withPart({ ...spring, nails: nail } as Part))).toThrow(CourseParseError);
    expect(() => parseCourse({ ...base, parts: [{ ...base.parts[0], nails: nail }, base.parts[1]] })).toThrow(CourseParseError);
    expect(() => parseCourse(withPart(rect()))).not.toThrow();
    const free = createPart({ kind: 'shape', shape: 'rect', mobility: 'free' }, { x: 1, y: 1 }, 'fr');
    expect(() => parseCourse(withPart({ ...free, nails: nail } as Part))).not.toThrow();
  });
});

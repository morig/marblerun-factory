import { describe, expect, it } from 'vitest';
import { MARBLE_COLORS, MARBLE_COUNT } from '../../src/config';
import {
  CourseParseError,
  clampSize,
  createCourse,
  createPart,
  extendCourse,
  isFree,
  parseCourse,
} from '../../src/model/course';
import type { Course, Part } from '../../src/model/types';
import { free } from '../helpers/courses';

describe('course model', () => {
  it('[REQ-CRS-02] a new course is 9u wide and 5 screens tall', () => {
    const c = createCourse(1);
    expect(c.width).toBe(9);
    expect(c.height).toBe(90);
    expect(c.schemaVersion).toBe(1);
  });

  it('[REQ-PRT-09][REQ-PRT-10] a new course has one start near the top and one goal near the bottom', () => {
    const c = createCourse(1);
    const starts = c.parts.filter((p) => p.kind === 'start');
    const goals = c.parts.filter((p) => p.kind === 'goal');
    expect(starts).toHaveLength(1);
    expect(starts[0]).toMatchObject({ x: 4.5, y: 2 });
    expect(goals).toHaveLength(1);
    expect(goals[0]).toMatchObject({ x: 4.5, y: 88 });
  });

  it('[REQ-CRS-02] extendCourse adds one screen until 20 screens', () => {
    let c: Course | null = createCourse(1);
    expect(extendCourse(c)!.height).toBe(108);
    for (let i = 5; i < 20; i++) c = extendCourse(c!);
    expect(c!.height).toBe(360);
    expect(extendCourse(c!)).toBeNull();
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

import { beforeAll, describe, expect, it } from 'vitest';
import { SNAP_DISTANCE } from '../../src/config';
import { placeNail, placePart } from '../../src/editor/placement';
import { partAabb } from '../../src/model/geometry';
import type { Part } from '../../src/model/types';
import { initPhysics } from '../../src/physics/rapier';
import { course, fixed, floor, force, free } from '../helpers/courses';

beforeAll(initPhysics);

const deg = (d: number) => (d * Math.PI) / 180;

describe('placePart', () => {
  it('[REQ-EDT-06] a free part within 5° of vertical or horizontal is straightened', () => {
    const c = course([]);
    expect((placePart(c, free('rect', 4.5, 5, 0.15, 1.2, deg(4))) as any).part.angle).toBe(0);
    expect((placePart(c, free('rect', 4.5, 5, 0.15, 1.2, deg(92))) as any).part.angle).toBeCloseTo(Math.PI / 2);
    expect((placePart(c, free('rect', 4.5, 5, 0.15, 1.2, deg(6))) as any).part.angle).toBeCloseTo(deg(6));
  });
  it('[REQ-EDT-06] fixed parts are not straightened', () => {
    expect((placePart(course([]), fixed('rect', 4.5, 5, 2, 0.2, deg(4))) as any).part.angle).toBeCloseTo(deg(4));
  });
  it('[REQ-EDT-06] a free part released 0.2u above a floor lands on it', () => {
    const r = placePart(course([floor(10)]), free('rect', 4.5, 9.1, 0.15, 1.2)); // 底 9.7
    expect(r.ok).toBe(true); expect((r as any).part.y).toBeCloseTo(9.9 - 0.6 - 0.002, 3);
  });
  it('[REQ-EDT-06] a free part slightly sunk into a floor is lifted onto it', () => {
    const r = placePart(course([floor(10)]), free('rect', 4.5, 9.35, 0.15, 1.2)); // 底 9.95
    expect(r.ok).toBe(true); expect((r as any).part.y).toBeCloseTo(9.298, 2);
  });
  it('[REQ-EDT-06] a free part far above everything stays where it was released', () => {
    expect((placePart(course([floor(10)]), free('rect', 4.5, 5, 1, 0.2)) as any).part.y).toBe(5);
  });
  it('[REQ-EDT-07] a free part overlapping a fixed part is rejected', () => {
    expect(placePart(course([floor(10)]), free('rect', 4.5, 10, 1, 0.5))).toEqual({ ok: false, reason: 'overlap' });
  });
  it('[REQ-EDT-07] fixed parts may overlap each other, including force parts and markers', () => {
    const c = course([fixed('rect', 4.5, 10, 4, 0.2, deg(30))]);
    expect(placePart(c, fixed('rect', 4.5, 10, 4, 0.2, deg(-30))).ok).toBe(true);
    expect(placePart(c, force('spring', 4.5, 10)).ok).toBe(true);
  });
  it('[REQ-EDT-07] a fixed part dropped onto a free part is rejected', () => {
    expect(placePart(course([free('rect', 4.5, 5, 1, 1, 0, [], 'm')]), fixed('rect', 4.5, 5, 2, 0.2)).ok).toBe(false);
  });
  it('[REQ-EDT-07] moving a part ignores its own previous position', () => {
    const m = free('rect', 4.5, 5, 1, 1, 0, [], 'm');
    expect(placePart(course([m]), { ...m, x: 4.7 }).ok).toBe(true);
  });
  it('[REQ-CRS-03] parts are kept inside the course bounds', () => {
    const c = course([]);
    const a = partAabb((placePart(c, free('rect', 8.8, 5, 2, 0.2)) as any).part); expect(a.maxX).toBeLessThanOrEqual(9 + 1e-9);
    const b = partAabb((placePart(c, fixed('rect', 4.5, -3, 2, 0.2)) as any).part); expect(b.minY).toBeGreaterThanOrEqual(-1e-9);
  });
});

describe('placePart edge cases', () => {
  it('[REQ-CRS-03] a part wider than the course is centered on that axis', () => {
    const r = placePart(course([]), fixed('rect', 2, 5, 9.5, 0.2)) as any;
    expect(r.part.x).toBeCloseTo(4.5);
  });
  it('[REQ-CRS-03] a part below the course bottom is moved back inside', () => {
    const c = course([], { height: 36 });
    const r = placePart(c, fixed('rect', 4.5, 40, 2, 0.2)) as any;
    expect(partAabb(r.part).maxY).toBeLessThanOrEqual(36 + 1e-9);
  });
  it('[REQ-EDT-06] a free part sunk deeper than the snap distance is rejected, not moved', () => {
    const slab = fixed('rect', 4.5, 11, 4, 2); // 上面 10
    // 底 10 + SNAP_DISTANCE + 0.2 なので、最大まで持ち上げても抜けない
    const r = placePart(course([slab]), free('rect', 4.5, 10 + SNAP_DISTANCE + 0.2 - 0.6, 0.15, 1.2));
    expect(r).toEqual({ ok: false, reason: 'overlap' });
  });
  it('[REQ-EDT-07] a free part may not overlap the start marker', () => {
    expect(placePart(course([]), free('rect', 4.5, 2, 1, 0.2))).toEqual({ ok: false, reason: 'overlap' });
  });
  it('[REQ-EDT-07] a fixed part may overlap the start marker', () => {
    expect(placePart(course([]), fixed('rect', 4.5, 2, 1, 0.2)).ok).toBe(true);
  });
  it('[REQ-EDT-06] a free part does not snap onto a goal marker', () => {
    // goal at y=34 (height 36), 0.6 thick: top 33.7. Released 0.1 above it.
    const r = placePart(course([]), free('rect', 4.5, 33.7 - 0.1 - 0.1, 1, 0.2)) as any;
    expect(r.ok).toBe(true); expect(r.part.y).toBe(33.5);
  });
  it('[REQ-EDT-06] a free part lands on a free part beneath it', () => {
    const base = free('rect', 4.5, 10, 4, 0.2, 0, [], 'base'); // 上面 9.9
    const r = placePart(course([base]), free('rect', 4.5, 9.2, 0.5, 1)) as any; // 底 9.7
    expect(r.ok).toBe(true); expect(r.part.y).toBeCloseTo(9.9 - 0.5 - 0.002, 3);
  });
  it('[REQ-EDT-06] a free circle lands on a floor', () => {
    const r = placePart(course([floor(10)]), free('circle', 4.5, 9.4, 1, 1)) as any; // 底 9.9 でちょうど接する
    expect(r.ok).toBe(true); expect(r.part.y).toBeLessThanOrEqual(9.4 + 1e-9);
  });
  it('[REQ-EDT-07] does not mutate the course or the candidate', () => {
    const c = course([floor(10)]);
    const cand = free('rect', 4.5, 9.1, 0.15, 1.2, deg(3));
    const before = JSON.stringify([c, cand]);
    const r = placePart(c, cand) as any;
    expect(JSON.stringify([c, cand])).toBe(before);
    expect(r.part).not.toBe(cand);
  });
});

describe('placeNail', () => {
  it('[REQ-PRT-04] a nail lands on the topmost free part under the point', () => {
    const c = course([fixed('rect', 4.5, 5, 4, 1, 0, 'f'), free('rect', 4.5, 8, 3, 0.2, 0, [], 'm')]);
    expect(placeNail(c, { x: 5.5, y: 8 })).toEqual({ ok: true, partId: 'm', local: { x: 1, y: 0 } });
    expect(placeNail(c, { x: 4.5, y: 5 })).toEqual({ ok: false, reason: 'no-free-part' });
    expect(placeNail(c, { x: 1, y: 20 })).toEqual({ ok: false, reason: 'no-free-part' });
  });
  it('[REQ-PRT-04] overlapping free parts: the later (upper) one gets the nail', () => {
    const parts: Part[] = [free('rect', 4.5, 8, 3, 1, 0, [], 'a'), free('rect', 4.5, 8, 3, 1, 0, [], 'b')];
    expect((placeNail(course(parts), { x: 4.5, y: 8 }) as any).partId).toBe('b');
  });
  it('[REQ-PRT-04] the nail position is returned in the part’s local coordinates', () => {
    const c = course([free('rect', 4.5, 8, 3, 0.2, Math.PI / 2, [], 'm')]);
    const r = placeNail(c, { x: 4.5, y: 9 }) as any; // 回転した部品の下側 → ローカルの +x 側
    expect(r.ok).toBe(true); expect(r.local.x).toBeCloseTo(1); expect(r.local.y).toBeCloseTo(0);
  });
});

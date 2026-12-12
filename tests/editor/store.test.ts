import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { UNDO_LIMIT } from '../../src/config';
import { EditorStore } from '../../src/editor/store';
import { findPart } from '../../src/model/course';
import type { Course, Part, ShapePart } from '../../src/model/types';
import { initPhysics } from '../../src/physics/rapier';
import { course, domino, fixed, floor, force, free } from '../helpers/courses';

beforeAll(initPhysics);
afterEach(() => vi.useRealTimers());

const mk = () => {
  const saves: Course[] = [];
  return { store: new EditorStore(course([floor(10)]), { onSave: (c) => saves.push(c) }), saves };
};

describe('EditorStore', () => {
  it('[REQ-CRS-04] a successful command requests a save with the new course', () => {
    const { store, saves } = mk(); expect(store.apply({ type: 'add', part: free('rect', 4.5, 5, 1, 0.2, 0, [], 'm') })).toEqual({ ok: true });
    expect(saves.at(-1)!.parts.some(p => p.id === 'm')).toBe(true);
  });
  it('[REQ-EDT-04] undo restores the previous course and keeps at most 50 steps', () => {
    const { store } = mk(); expect(store.canUndo()).toBe(false);
    store.apply({ type: 'add', part: free('rect', 4.5, 5, 1, 0.2, 0, [], 'm') }); expect(store.undo()).toBe(true);
    expect(store.course.parts.some(p => p.id === 'm')).toBe(false);
    for (let i = 0; i < 51; i++) store.apply({ type: 'add', part: fixed('rect', 4.5, 20 + i * 0.5, 1, 0.2, 0, `f${i}`) });
    let n = 0; while (store.undo()) n++; expect(n).toBe(50);
  });
  it('[REQ-PRT-01] update cannot change mobility', () => {
    const { store } = mk(); store.apply({ type: 'add', part: free('rect', 4.5, 5, 1, 0.2, 0, [], 'm') });
    const m = findPart(store.course, 'm') as ShapePart;
    expect(store.apply({ type: 'update', part: { ...m, mobility: 'fixed' } })).toEqual({ ok: false, reason: 'mobility-change' });
  });
  it('[REQ-PRT-09][REQ-PRT-10] start and goal can move but cannot be deleted, resized or rotated', () => {
    const { store } = mk(); const s = store.course.parts.find(p => p.kind === 'start')!;
    expect(store.apply({ type: 'delete', partId: s.id })).toEqual({ ok: false, reason: 'protected' });
    store.apply({ type: 'update', part: { ...s, x: 3, w: 1, angle: 1 } });
    expect(findPart(store.course, s.id)).toMatchObject({ x: 3, w: s.w, angle: 0 });
  });
  it('[REQ-EDT-08] ghosts are recomputed after each command', () => {
    const { store } = mk(); expect(store.ghosts).toEqual([]);
    store.apply({ type: 'add', part: domino(4.5, 10, (20 * Math.PI) / 180, 'd') }); expect(store.ghosts.map(g => g.partId)).toEqual(['d']);
  });
  it('[REQ-EDT-05] recomputing ghosts never moves parts in the course', () => {
    const { store } = mk(); store.apply({ type: 'add', part: domino(4.5, 10, (20 * Math.PI) / 180, 'd') });
    const placed = findPart(store.course, 'd'); store.apply({ type: 'add', part: fixed('rect', 4.5, 20, 1, 0.2, 0, 'f') });
    expect(findPart(store.course, 'd')).toEqual(placed); expect(store.ghosts).toHaveLength(1);
  });
  it('a rejected command changes nothing and saves nothing', () => {
    const { store, saves } = mk(); const before = store.course;
    expect(store.apply({ type: 'add', part: free('rect', 4.5, 10, 1, 0.5) }).ok).toBe(false);
    expect(store.course).toBe(before); expect(saves).toHaveLength(0); expect(store.canUndo()).toBe(false);
  });
  it('nails can be added, moved and deleted; deleting a selected part clears the selection', () => {
    const { store } = mk(); store.apply({ type: 'add', part: free('rect', 4.5, 5, 3, 0.2, 0, [], 'm') });
    expect(store.apply({ type: 'addNail', point: { x: 5, y: 5 } })).toEqual({ ok: true });
    expect((findPart(store.course, 'm') as ShapePart).nails).toEqual([{ x: 0.5, y: 0 }]);
    expect(store.apply({ type: 'moveNail', partId: 'm', index: 0, point: { x: 4, y: 5 } })).toEqual({ ok: true });
    expect(store.apply({ type: 'deleteNail', partId: 'm', index: 0 })).toEqual({ ok: true });
    store.selection = { kind: 'part', partId: 'm' }; store.apply({ type: 'delete', partId: 'm' }); expect(store.selection).toBeNull();
  });
});

describe('EditorStore: placement and results', () => {
  it('[REQ-EDT-06] add and update store the part exactly as placePart returns it', () => {
    const { store } = mk();
    store.apply({ type: 'add', part: free('rect', 4.5, 9.1, 0.15, 1.2, (4 * Math.PI) / 180, [], 'm') }); // 4° off, 0.2u above the floor
    const added = findPart(store.course, 'm')!;
    expect(added.angle).toBe(0); expect(added.y).toBeCloseTo(9.9 - 0.6 - 0.002, 3);
    store.apply({ type: 'update', part: { ...added, x: 6, y: 9.1 } }); // lifted 0.2u above the floor again
    expect(findPart(store.course, 'm')).toMatchObject({ x: 6, y: expect.closeTo(9.9 - 0.6 - 0.002, 3) });
  });
  it('[REQ-EDT-07] update into another part is rejected as overlap and keeps the course', () => {
    const { store, saves } = mk();
    store.apply({ type: 'add', part: free('rect', 2, 5, 1, 0.2, 0, [], 'a') });
    store.apply({ type: 'add', part: free('rect', 6, 5, 1, 2, 0, [], 'b') }); // too tall to be lifted over
    const before = store.course; const saved = saves.length; const a = findPart(before, 'a')!;
    expect(store.apply({ type: 'update', part: { ...a, x: 6 } })).toEqual({ ok: false, reason: 'overlap' });
    expect(store.course).toBe(before); expect(saves).toHaveLength(saved);
  });
  it('[REQ-PRT-01] update cannot change kind or shape either', () => {
    const { store } = mk(); store.apply({ type: 'add', part: free('rect', 4.5, 5, 1, 0.2, 0, [], 'm') });
    const m = findPart(store.course, 'm') as ShapePart;
    expect(store.apply({ type: 'update', part: { ...m, shape: 'circle' } })).toEqual({ ok: false, reason: 'mobility-change' });
    const asFan: Part = { id: 'm', kind: 'fan', x: m.x, y: m.y, angle: 0, w: m.w, h: m.h };
    expect(store.apply({ type: 'update', part: asFan })).toEqual({ ok: false, reason: 'mobility-change' });
  });
  it('[REQ-PRT-01] a force part can be added, moved and rotated', () => {
    const { store } = mk(); store.apply({ type: 'add', part: force('cannon', 4.5, 5, 0, 'c') });
    const c = findPart(store.course, 'c')!;
    expect(store.apply({ type: 'update', part: { ...c, x: 3, angle: 1 } })).toEqual({ ok: true });
    expect(findPart(store.course, 'c')).toMatchObject({ x: 3, angle: 1 });
  });
  it('[REQ-PRT-09] a marker moved out of the course is kept inside, keeping its size and angle', () => {
    const { store } = mk(); const g = store.course.parts.find(p => p.kind === 'goal')!;
    expect(store.apply({ type: 'update', part: { ...g, x: -50, w: 1, h: 1, angle: 1 } })).toEqual({ ok: true });
    const moved = findPart(store.course, g.id)!;
    expect(moved).toMatchObject({ w: g.w, h: g.h, angle: 0 }); expect(moved.x).toBeGreaterThanOrEqual(g.w / 2 - 1e-9);
  });
  it('[REQ-PRT-10] a marker cannot be dropped onto a free part', () => {
    const { store } = mk(); store.apply({ type: 'add', part: free('rect', 4.5, 5, 1, 0.2, 0, [], 'm') });
    const s = store.course.parts.find(p => p.kind === 'start')!;
    expect(store.apply({ type: 'update', part: { ...s, x: 4.5, y: 5 } })).toEqual({ ok: false, reason: 'overlap' });
  });
  it('an unknown part id is not-found for update, delete and the nail commands', () => {
    const { store, saves } = mk(); const before = store.course;
    expect(store.apply({ type: 'update', part: free('rect', 4.5, 5, 1, 0.2, 0, [], 'nope') })).toEqual({ ok: false, reason: 'not-found' });
    expect(store.apply({ type: 'delete', partId: 'nope' })).toEqual({ ok: false, reason: 'not-found' });
    expect(store.apply({ type: 'moveNail', partId: 'nope', index: 0, point: { x: 1, y: 1 } })).toEqual({ ok: false, reason: 'not-found' });
    expect(store.apply({ type: 'deleteNail', partId: 'nope', index: 0 })).toEqual({ ok: false, reason: 'not-found' });
    expect(store.course).toBe(before); expect(saves).toHaveLength(0);
  });
});

describe('EditorStore: nails', () => {
  const withNail = () => {
    const made = mk(); made.store.apply({ type: 'add', part: free('rect', 4.5, 5, 3, 0.2, 0, [], 'm') });
    made.store.apply({ type: 'addNail', point: { x: 5, y: 5 } }); return made;
  };
  it('[REQ-PRT-04] addNail with no free part under the point is no-free-part', () => {
    const { store, saves } = mk(); store.apply({ type: 'add', part: fixed('rect', 4.5, 5, 3, 0.2, 0, 'f') }); const before = store.course; const saved = saves.length;
    expect(store.apply({ type: 'addNail', point: { x: 4.5, y: 5 } })).toEqual({ ok: false, reason: 'no-free-part' });
    expect(store.course).toBe(before); expect(saves).toHaveLength(saved);
  });
  it('[REQ-PRT-04] moveNail to a point outside the same part is no-free-part', () => {
    const { store } = withNail(); const before = store.course;
    expect(store.apply({ type: 'moveNail', partId: 'm', index: 0, point: { x: 8, y: 5 } })).toEqual({ ok: false, reason: 'no-free-part' });
    expect(store.course).toBe(before);
  });
  it('[REQ-PRT-04] moveNail and deleteNail with an out-of-range index are not-found', () => {
    const { store } = withNail();
    for (const index of [1, -1, 0.5]) {
      expect(store.apply({ type: 'moveNail', partId: 'm', index, point: { x: 4, y: 5 } })).toEqual({ ok: false, reason: 'not-found' });
      expect(store.apply({ type: 'deleteNail', partId: 'm', index })).toEqual({ ok: false, reason: 'not-found' });
    }
  });
  it('[REQ-PRT-04] nail commands never change the part itself', () => {
    const { store } = withNail(); const before = findPart(store.course, 'm') as ShapePart;
    store.apply({ type: 'moveNail', partId: 'm', index: 0, point: { x: 4, y: 5 } });
    const after = findPart(store.course, 'm') as ShapePart;
    expect(after).toEqual({ ...before, nails: [{ x: -0.5, y: 0 }] });
  });
  it('[REQ-EDT-04] undo takes a nail back', () => {
    const { store } = withNail(); store.apply({ type: 'deleteNail', partId: 'm', index: 0 });
    expect((findPart(store.course, 'm') as ShapePart).nails).toEqual([]);
    store.undo(); expect((findPart(store.course, 'm') as ShapePart).nails).toEqual([{ x: 0.5, y: 0 }]);
  });
  it('a selected nail is cleared when it is deleted or when a lower nail shifts it, and kept otherwise', () => {
    const { store } = withNail(); store.apply({ type: 'addNail', point: { x: 4, y: 5 } }); store.apply({ type: 'addNail', point: { x: 3.5, y: 5 } });
    store.selection = { kind: 'nail', partId: 'm', index: 1 };
    store.apply({ type: 'moveNail', partId: 'm', index: 2, point: { x: 3.2, y: 5 } }); expect(store.selection).toEqual({ kind: 'nail', partId: 'm', index: 1 });
    store.apply({ type: 'deleteNail', partId: 'm', index: 2 }); expect(store.selection).toEqual({ kind: 'nail', partId: 'm', index: 1 });
    store.apply({ type: 'deleteNail', partId: 'm', index: 0 }); expect(store.selection).toBeNull();
    store.selection = { kind: 'nail', partId: 'm', index: 0 }; store.apply({ type: 'deleteNail', partId: 'm', index: 0 }); expect(store.selection).toBeNull();
  });
});

describe('EditorStore: selection', () => {
  it('a selection that is still valid after a command is left alone', () => {
    const { store } = mk(); store.apply({ type: 'add', part: free('rect', 4.5, 5, 1, 0.2, 0, [], 'm') });
    store.selection = { kind: 'part', partId: 'm' };
    store.apply({ type: 'add', part: fixed('rect', 4.5, 20, 1, 0.2, 0, 'f') });
    store.apply({ type: 'update', part: { ...(findPart(store.course, 'm') as ShapePart), x: 3 } });
    expect(store.selection).toEqual({ kind: 'part', partId: 'm' });
  });
  it('[REQ-EDT-04] undo clears a selection whose part no longer exists', () => {
    const { store } = mk(); store.apply({ type: 'add', part: free('rect', 4.5, 5, 1, 0.2, 0, [], 'm') });
    store.selection = { kind: 'part', partId: 'm' }; store.undo(); expect(store.selection).toBeNull();
  });
  it('[REQ-EDT-04] undo clears a nail selection whose nail no longer exists, and keeps a valid one', () => {
    const { store } = mk(); store.apply({ type: 'add', part: free('rect', 4.5, 5, 3, 0.2, 0, [], 'm') });
    store.apply({ type: 'addNail', point: { x: 5, y: 5 } });
    store.selection = { kind: 'nail', partId: 'm', index: 0 }; store.apply({ type: 'moveNail', partId: 'm', index: 0, point: { x: 4, y: 5 } });
    store.undo(); expect(store.selection).toEqual({ kind: 'nail', partId: 'm', index: 0 });
    store.undo(); expect(store.selection).toBeNull();
  });
});

describe('EditorStore: undo and notifications', () => {
  it('[REQ-EDT-04][REQ-CRS-04] undo requests a save with the restored course and recomputes ghosts', () => {
    const { store, saves } = mk(); store.apply({ type: 'add', part: domino(4.5, 10, (20 * Math.PI) / 180, 'd') });
    expect(store.ghosts).toHaveLength(1); const saved = saves.length;
    expect(store.undo()).toBe(true);
    expect(saves).toHaveLength(saved + 1); expect(saves.at(-1)).toBe(store.course);
    expect(store.course.parts.some(p => p.id === 'd')).toBe(false); expect(store.ghosts).toEqual([]);
  });
  it('[REQ-EDT-04] undo with nothing to undo returns false, saves nothing and tells no one', () => {
    const { store, saves } = mk(); const listener = vi.fn(); store.subscribe(listener); const before = store.course;
    expect(store.undo()).toBe(false); expect(store.course).toBe(before); expect(saves).toHaveLength(0); expect(listener).not.toHaveBeenCalled();
  });
  it('[REQ-EDT-04] undo steps back through several commands in order', () => {
    const { store } = mk();
    store.apply({ type: 'add', part: fixed('rect', 2, 20, 1, 0.2, 0, 'a') }); store.apply({ type: 'add', part: fixed('rect', 6, 20, 1, 0.2, 0, 'b') });
    store.undo(); expect(store.course.parts.map(p => p.id)).toContain('a'); expect(store.course.parts.map(p => p.id)).not.toContain('b');
    store.undo(); expect(store.course.parts.map(p => p.id)).not.toContain('a'); expect(store.canUndo()).toBe(false);
  });
  it('[REQ-EDT-04] the history holds UNDO_LIMIT steps', () => {
    const { store } = mk();
    for (let i = 0; i < UNDO_LIMIT + 3; i++) store.apply({ type: 'add', part: fixed('rect', 4.5, 20 + i * 0.5, 1, 0.2, 0, `f${i}`) });
    let n = 0; while (store.undo()) n++; expect(n).toBe(UNDO_LIMIT);
  });
  it('subscribers hear about successful commands and undo, not rejected ones, and can unsubscribe', () => {
    const { store } = mk(); const listener = vi.fn(); const off = store.subscribe(listener);
    store.apply({ type: 'add', part: free('rect', 4.5, 5, 1, 0.2, 0, [], 'm') }); expect(listener).toHaveBeenCalledTimes(1);
    store.apply({ type: 'delete', partId: 'nope' }); expect(listener).toHaveBeenCalledTimes(1);
    store.undo(); expect(listener).toHaveBeenCalledTimes(2);
    off(); store.apply({ type: 'add', part: free('rect', 4.5, 5, 1, 0.2, 0, [], 'm') }); expect(listener).toHaveBeenCalledTimes(2);
  });
  it('a listener sees the new state, and unsubscribing inside a notification is safe', () => {
    const { store } = mk(); const seen: number[] = []; let off = () => {};
    off = store.subscribe(() => { seen.push(store.course.parts.length); off(); });
    const other = vi.fn(); store.subscribe(other);
    store.apply({ type: 'add', part: free('rect', 4.5, 5, 1, 0.2, 0, [], 'm') });
    expect(seen).toEqual([store.course.parts.length]); expect(other).toHaveBeenCalledTimes(1);
  });
  it('[REQ-CRS-04] each new course gets a fresh updatedAt and the previous course is never mutated', () => {
    vi.useFakeTimers(); vi.setSystemTime(1000);
    const { store } = mk(); const initial = store.course; const snapshot = structuredClone(initial);
    vi.setSystemTime(2000); store.apply({ type: 'add', part: free('rect', 4.5, 5, 3, 0.2, 0, [], 'm') });
    const added = store.course; const addedSnapshot = structuredClone(added);
    expect(added).not.toBe(initial); expect(added.updatedAt).toBe(2000);
    vi.setSystemTime(3000); store.apply({ type: 'addNail', point: { x: 5, y: 5 } });
    expect(store.course.updatedAt).toBe(3000);
    vi.setSystemTime(4000); store.apply({ type: 'moveNail', partId: 'm', index: 0, point: { x: 4, y: 5 } });
    store.apply({ type: 'deleteNail', partId: 'm', index: 0 }); store.apply({ type: 'delete', partId: 'm' });
    expect(initial).toEqual(snapshot); expect(added).toEqual(addedSnapshot);
    vi.setSystemTime(5000); store.undo(); expect(store.course.updatedAt).toBe(5000);
  });
  it('[REQ-EDT-05] the constructor computes ghosts for the course it is given', () => {
    const store = new EditorStore(course([floor(10), domino(4.5, 10, (20 * Math.PI) / 180, 'd')]), { onSave: () => {} });
    expect(store.ghosts.map(g => g.partId)).toEqual(['d']);
  });
});

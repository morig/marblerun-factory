import { describe, expect, it } from 'vitest';
import { GestureRecognizer, hitTestEditor, type GestureIntent, type HitTarget } from '../../src/editor/gestures';
import { localToWorld, worldToLocal } from '../../src/model/geometry';
import { findPart } from '../../src/model/course';
import { handlePositions } from '../../src/render/handles';
import { screenToWorld, worldToScreen } from '../../src/render/view';
import { course, fixed, free } from '../helpers/courses';

const part = (id = 'p'): HitTarget => ({ kind: 'part', partId: id });
const empty: HitTarget = { kind: 'empty' };

function pinchOf(intents: GestureIntent[]): Extract<GestureIntent, { type: 'pinch' }> {
  expect(intents).toHaveLength(1);
  const [i] = intents;
  if (i.type !== 'pinch') throw new Error(`expected a pinch, got ${i.type}`);
  return i;
}

describe('GestureRecognizer', () => {
  it('[REQ-EDT-03] a press without movement is a tap', () => {
    const g = new GestureRecognizer(() => part());
    expect(g.handle({ type: 'down', id: 1, x: 10, y: 10 })).toEqual([]);
    expect(g.handle({ type: 'up', id: 1, x: 12, y: 11 })).toEqual([{ type: 'tap', target: part() }]);
  });

  it('[REQ-EDT-03] moving more than 6px turns the press into a drag', () => {
    const g = new GestureRecognizer(() => part());
    g.handle({ type: 'down', id: 1, x: 10, y: 10 });
    expect(g.handle({ type: 'move', id: 1, x: 13, y: 10 })).toEqual([]);
    expect(g.handle({ type: 'move', id: 1, x: 20, y: 10 }).map((i) => i.type)).toEqual(['dragStart', 'dragMove']);
    expect(g.handle({ type: 'up', id: 1, x: 22, y: 10 })).toEqual([{ type: 'dragEnd', target: part(), x: 22, y: 10 }]);
  });

  it('[REQ-EDT-03] dragging empty space is a drag on empty (scroll)', () => {
    const g = new GestureRecognizer(() => ({ kind: 'empty' }));
    g.handle({ type: 'down', id: 1, x: 0, y: 0 });
    expect(g.handle({ type: 'move', id: 1, x: 0, y: 30 })[0]).toMatchObject({ type: 'dragStart', target: { kind: 'empty' } });
  });

  it('[REQ-EDT-03] a second finger cancels the drag and starts a pinch', () => {
    const g = new GestureRecognizer(() => part());
    g.handle({ type: 'down', id: 1, x: 100, y: 100 });
    g.handle({ type: 'move', id: 1, x: 120, y: 100 });
    expect(g.handle({ type: 'down', id: 2, x: 200, y: 100 })).toEqual([{ type: 'dragCancel', target: part() }]);
    const p = pinchOf(g.handle({ type: 'move', id: 2, x: 280, y: 100 }));
    expect(p.scale).toBeCloseTo(2); // 指の間隔 80 → 160
  });

  it('a cancelled pointer cancels the drag', () => {
    const g = new GestureRecognizer(() => part());
    g.handle({ type: 'down', id: 1, x: 0, y: 0 });
    g.handle({ type: 'move', id: 1, x: 20, y: 0 });
    expect(g.handle({ type: 'cancel', id: 1, x: 20, y: 0 })).toEqual([{ type: 'dragCancel', target: part() }]);
  });

  it('[REQ-EDT-03] the hit test runs once, on down, and fixes the target for the whole press', () => {
    const seen: Array<[number, number]> = [];
    const targets = [part('a'), part('b'), part('c')];
    const g = new GestureRecognizer((x, y) => {
      seen.push([x, y]);
      return targets[seen.length - 1];
    });
    g.handle({ type: 'down', id: 1, x: 5, y: 6 });
    const start = g.handle({ type: 'move', id: 1, x: 40, y: 6 });
    g.handle({ type: 'move', id: 1, x: 80, y: 6 });
    const end = g.handle({ type: 'up', id: 1, x: 90, y: 6 });
    expect(seen).toEqual([[5, 6]]);
    expect(start[0]).toMatchObject({ type: 'dragStart', target: part('a') });
    expect(end).toEqual([{ type: 'dragEnd', target: part('a'), x: 90, y: 6 }]);
  });

  it('[REQ-EDT-03] dragStart carries the down point; dragMove and dragEnd carry the current point', () => {
    const g = new GestureRecognizer(() => part());
    g.handle({ type: 'down', id: 1, x: 10, y: 10 });
    expect(g.handle({ type: 'move', id: 1, x: 30, y: 25 })).toEqual([
      { type: 'dragStart', target: part(), x: 10, y: 10 },
      { type: 'dragMove', target: part(), x: 30, y: 25 },
    ]);
    expect(g.handle({ type: 'move', id: 1, x: 31, y: 26 })).toEqual([{ type: 'dragMove', target: part(), x: 31, y: 26 }]);
    expect(g.handle({ type: 'up', id: 1, x: 33, y: 27 })).toEqual([{ type: 'dragEnd', target: part(), x: 33, y: 27 }]);
  });

  it('[REQ-EDT-03] the drag threshold is the straight-line distance: exactly 6px is still a tap', () => {
    const g = new GestureRecognizer(() => part());
    g.handle({ type: 'down', id: 1, x: 0, y: 0 });
    expect(g.handle({ type: 'move', id: 1, x: 6, y: 0 })).toEqual([]);
    expect(g.handle({ type: 'move', id: 1, x: 4, y: 4 })).toEqual([]); // 5.66px on the diagonal
    expect(g.handle({ type: 'up', id: 1, x: 4, y: 4 })).toEqual([{ type: 'tap', target: part() }]);
  });

  it('[REQ-EDT-03] a diagonal move beyond 6px is a drag, though each axis alone is under 6', () => {
    const g = new GestureRecognizer(() => part());
    g.handle({ type: 'down', id: 1, x: 0, y: 0 });
    expect(g.handle({ type: 'move', id: 1, x: 5, y: 5 }).map((i) => i.type)).toEqual(['dragStart', 'dragMove']); // 7.07px
  });

  it('[REQ-EDT-03] wandering back to the start after a drag began is still a drag', () => {
    const g = new GestureRecognizer(() => part());
    g.handle({ type: 'down', id: 1, x: 0, y: 0 });
    g.handle({ type: 'move', id: 1, x: 30, y: 0 });
    expect(g.handle({ type: 'move', id: 1, x: 0, y: 0 })).toEqual([{ type: 'dragMove', target: part(), x: 0, y: 0 }]);
    expect(g.handle({ type: 'up', id: 1, x: 0, y: 0 })).toEqual([{ type: 'dragEnd', target: part(), x: 0, y: 0 }]);
  });

  it('[REQ-EDT-03] the next press after a tap is a fresh gesture with a fresh hit test', () => {
    let n = 0;
    const g = new GestureRecognizer(() => part(`p${++n}`));
    g.handle({ type: 'down', id: 1, x: 0, y: 0 });
    g.handle({ type: 'up', id: 1, x: 0, y: 0 });
    g.handle({ type: 'down', id: 2, x: 50, y: 50 });
    expect(g.handle({ type: 'up', id: 2, x: 50, y: 50 })).toEqual([{ type: 'tap', target: part('p2') }]);
  });

  it('[REQ-EDT-03] a second finger during a press that is not yet a drag starts a pinch without a dragCancel', () => {
    const g = new GestureRecognizer(() => part());
    g.handle({ type: 'down', id: 1, x: 100, y: 100 });
    expect(g.handle({ type: 'down', id: 2, x: 200, y: 100 })).toEqual([]);
    // The first finger's tap is gone: lifting both fingers produces nothing.
    expect(g.handle({ type: 'up', id: 2, x: 200, y: 100 })).toEqual([]);
    expect(g.handle({ type: 'up', id: 1, x: 100, y: 100 })).toEqual([]);
  });

  it('[REQ-EDT-03] the pinch baseline is both fingers at the moment the second one lands', () => {
    const g = new GestureRecognizer(() => part());
    g.handle({ type: 'down', id: 1, x: 100, y: 100 });
    g.handle({ type: 'move', id: 1, x: 120, y: 100 }); // dragging
    g.handle({ type: 'down', id: 2, x: 200, y: 100 }); // baseline: gap 80, midpoint (160, 100)
    const p = pinchOf(g.handle({ type: 'move', id: 2, x: 280, y: 100 })); // gap 160, midpoint (200, 100)
    expect(p.scale).toBeCloseTo(2);
    expect(p.cx).toBeCloseTo(200);
    expect(p.cy).toBeCloseTo(100);
    expect(p.dx).toBeCloseTo(40);
    expect(p.dy).toBeCloseTo(0);
  });

  it('[REQ-EDT-03] each pinch intent is an increment since the previous one', () => {
    const g = new GestureRecognizer(() => part());
    g.handle({ type: 'down', id: 1, x: 100, y: 100 });
    g.handle({ type: 'down', id: 2, x: 200, y: 100 }); // gap 100, midpoint (150, 100)
    const a = pinchOf(g.handle({ type: 'move', id: 2, x: 300, y: 100 })); // gap 200, midpoint (200, 100)
    expect(a.scale).toBeCloseTo(2);
    expect(a.dx).toBeCloseTo(50);
    const b = pinchOf(g.handle({ type: 'move', id: 2, x: 400, y: 120 })); // gap 300.7, midpoint (250, 110)
    expect(b.scale).toBeCloseTo(Math.hypot(300, 20) / 200);
    expect(b.dx).toBeCloseTo(50);
    expect(b.dy).toBeCloseTo(10);
    expect(b.cx).toBeCloseTo(250);
    expect(b.cy).toBeCloseTo(110);
    const c = pinchOf(g.handle({ type: 'move', id: 1, x: 100, y: 100 })); // finger 1 unchanged: nothing moved
    expect(c.scale).toBeCloseTo(1);
    expect(c.dx).toBeCloseTo(0);
    expect(c.dy).toBeCloseTo(0);
  });

  it('[REQ-EDT-03] moving the first finger during a pinch also pinches', () => {
    const g = new GestureRecognizer(() => part());
    g.handle({ type: 'down', id: 1, x: 100, y: 100 });
    g.handle({ type: 'down', id: 2, x: 200, y: 100 });
    const p = pinchOf(g.handle({ type: 'move', id: 1, x: 150, y: 100 })); // gap 100 → 50
    expect(p.scale).toBeCloseTo(0.5);
    expect(p.dx).toBeCloseTo(25);
  });

  it('[REQ-EDT-03] the remaining finger emits nothing after a pinch until every finger is up', () => {
    const g = new GestureRecognizer(() => part());
    g.handle({ type: 'down', id: 1, x: 100, y: 100 });
    g.handle({ type: 'down', id: 2, x: 200, y: 100 });
    g.handle({ type: 'move', id: 2, x: 250, y: 100 });
    expect(g.handle({ type: 'up', id: 2, x: 250, y: 100 })).toEqual([]);
    expect(g.handle({ type: 'move', id: 1, x: 300, y: 300 })).toEqual([]); // far past the threshold: still silent
    expect(g.handle({ type: 'up', id: 1, x: 300, y: 300 })).toEqual([]); // and no tap
    // Everything is up: a new press works again.
    g.handle({ type: 'down', id: 3, x: 5, y: 5 });
    expect(g.handle({ type: 'up', id: 3, x: 5, y: 5 })).toEqual([{ type: 'tap', target: part() }]);
  });

  it('[REQ-EDT-03] a finger landing after a pinch ended does not start a gesture until all fingers are up', () => {
    const g = new GestureRecognizer(() => part());
    g.handle({ type: 'down', id: 1, x: 100, y: 100 });
    g.handle({ type: 'down', id: 2, x: 200, y: 100 });
    g.handle({ type: 'up', id: 2, x: 200, y: 100 });
    expect(g.handle({ type: 'down', id: 3, x: 50, y: 50 })).toEqual([]);
    expect(g.handle({ type: 'move', id: 3, x: 90, y: 50 })).toEqual([]);
    expect(g.handle({ type: 'up', id: 3, x: 90, y: 50 })).toEqual([]);
    expect(g.handle({ type: 'up', id: 1, x: 100, y: 100 })).toEqual([]);
    g.handle({ type: 'down', id: 4, x: 5, y: 5 });
    expect(g.handle({ type: 'up', id: 4, x: 5, y: 5 })).toEqual([{ type: 'tap', target: part() }]);
  });

  it('[REQ-EDT-03] third and later fingers are ignored and do not disturb the pinch', () => {
    const g = new GestureRecognizer(() => part());
    g.handle({ type: 'down', id: 1, x: 100, y: 100 });
    g.handle({ type: 'down', id: 2, x: 200, y: 100 });
    expect(g.handle({ type: 'down', id: 3, x: 0, y: 0 })).toEqual([]);
    expect(g.handle({ type: 'move', id: 3, x: 500, y: 500 })).toEqual([]);
    expect(g.handle({ type: 'up', id: 3, x: 500, y: 500 })).toEqual([]);
    const p = pinchOf(g.handle({ type: 'move', id: 2, x: 300, y: 100 }));
    expect(p.scale).toBeCloseTo(2);
  });

  it('[REQ-EDT-03] moves and ups of unknown ids are ignored', () => {
    const g = new GestureRecognizer(() => part());
    expect(g.handle({ type: 'move', id: 9, x: 1, y: 1 })).toEqual([]);
    expect(g.handle({ type: 'up', id: 9, x: 1, y: 1 })).toEqual([]);
    expect(g.handle({ type: 'cancel', id: 9, x: 1, y: 1 })).toEqual([]);
    g.handle({ type: 'down', id: 1, x: 0, y: 0 });
    expect(g.handle({ type: 'up', id: 9, x: 0, y: 0 })).toEqual([]);
    expect(g.handle({ type: 'up', id: 1, x: 0, y: 0 })).toEqual([{ type: 'tap', target: part() }]);
  });

  it('[REQ-EDT-03] a second down for a finger that is already down cancels its press and starts a fresh one', () => {
    let n = 0;
    const g = new GestureRecognizer(() => part(`p${++n}`));
    g.handle({ type: 'down', id: 1, x: 0, y: 0 });
    expect(g.handle({ type: 'down', id: 1, x: 50, y: 50 })).toEqual([]); // the first press was not a drag yet
    expect(g.handle({ type: 'up', id: 1, x: 51, y: 51 })).toEqual([{ type: 'tap', target: part('p2') }]);
  });

  it('[REQ-EDT-03] a second down for a finger that is dragging cancels the drag, then starts a fresh press', () => {
    let n = 0;
    const g = new GestureRecognizer(() => part(`p${++n}`));
    g.handle({ type: 'down', id: 1, x: 0, y: 0 });
    g.handle({ type: 'move', id: 1, x: 30, y: 0 });
    expect(g.handle({ type: 'down', id: 1, x: 50, y: 50 })).toEqual([{ type: 'dragCancel', target: part('p1') }]);
    expect(g.handle({ type: 'move', id: 1, x: 80, y: 50 })[0]).toMatchObject({ type: 'dragStart', target: part('p2'), x: 50, y: 50 });
  });

  it('[REQ-EDT-03] a second down for a pinching finger ends the pinch like a cancel', () => {
    const g = new GestureRecognizer(() => part());
    g.handle({ type: 'down', id: 1, x: 100, y: 100 });
    g.handle({ type: 'down', id: 2, x: 200, y: 100 });
    // Finger 2 "lands again": the pinch is over, and finger 1 is still down, so nothing starts.
    expect(g.handle({ type: 'down', id: 2, x: 300, y: 100 })).toEqual([]);
    expect(g.handle({ type: 'move', id: 2, x: 400, y: 100 })).toEqual([]);
    g.handle({ type: 'up', id: 2, x: 400, y: 100 });
    g.handle({ type: 'up', id: 1, x: 100, y: 100 });
    g.handle({ type: 'down', id: 3, x: 5, y: 5 });
    expect(g.handle({ type: 'up', id: 3, x: 5, y: 5 })).toEqual([{ type: 'tap', target: part() }]);
  });

  describe('reset', () => {
    it('[REQ-EDT-03] reset during a drag cancels it and forgets every finger', () => {
      const g = new GestureRecognizer(() => part());
      g.handle({ type: 'down', id: 1, x: 0, y: 0 });
      g.handle({ type: 'move', id: 1, x: 30, y: 0 });
      expect(g.reset()).toEqual([{ type: 'dragCancel', target: part() }]);
      // The lost finger's later events are ignored.
      expect(g.handle({ type: 'move', id: 1, x: 60, y: 0 })).toEqual([]);
      expect(g.handle({ type: 'up', id: 1, x: 60, y: 0 })).toEqual([]);
      // A new press is a fresh gesture.
      g.handle({ type: 'down', id: 2, x: 5, y: 5 });
      expect(g.handle({ type: 'up', id: 2, x: 5, y: 5 })).toEqual([{ type: 'tap', target: part() }]);
    });

    it('[REQ-EDT-03] reset when idle, or before a press became a drag, emits nothing', () => {
      const g = new GestureRecognizer(() => part());
      expect(g.reset()).toEqual([]);
      g.handle({ type: 'down', id: 1, x: 0, y: 0 });
      expect(g.reset()).toEqual([]);
      expect(g.handle({ type: 'up', id: 1, x: 0, y: 0 })).toEqual([]); // no tap from the forgotten press
    });

    it('[REQ-EDT-03] reset during a pinch emits nothing, and the next press works at once', () => {
      const g = new GestureRecognizer(() => part());
      g.handle({ type: 'down', id: 1, x: 100, y: 100 });
      g.handle({ type: 'down', id: 2, x: 200, y: 100 });
      expect(g.reset()).toEqual([]);
      // Without the reset, a press would be ignored until both pinch fingers were up.
      g.handle({ type: 'down', id: 3, x: 5, y: 5 });
      expect(g.handle({ type: 'up', id: 3, x: 5, y: 5 })).toEqual([{ type: 'tap', target: part() }]);
    });
  });

  it('[REQ-EDT-03] cancelling a press that is not yet a drag emits nothing and frees the recognizer', () => {
    const g = new GestureRecognizer(() => part());
    g.handle({ type: 'down', id: 1, x: 0, y: 0 });
    expect(g.handle({ type: 'cancel', id: 1, x: 1, y: 1 })).toEqual([]);
    g.handle({ type: 'down', id: 2, x: 5, y: 5 });
    expect(g.handle({ type: 'up', id: 2, x: 5, y: 5 })).toEqual([{ type: 'tap', target: part() }]);
  });

  it('[REQ-EDT-03] after a cancelled drag the next press is a fresh gesture', () => {
    const g = new GestureRecognizer(() => part());
    g.handle({ type: 'down', id: 1, x: 0, y: 0 });
    g.handle({ type: 'move', id: 1, x: 20, y: 0 });
    g.handle({ type: 'cancel', id: 1, x: 20, y: 0 });
    expect(g.handle({ type: 'move', id: 1, x: 40, y: 0 })).toEqual([]);
    g.handle({ type: 'down', id: 1, x: 0, y: 0 });
    expect(g.handle({ type: 'up', id: 1, x: 0, y: 0 })).toEqual([{ type: 'tap', target: part() }]);
  });

  it('[REQ-EDT-03] a cancelled finger during a pinch ends the pinch like a lift', () => {
    const g = new GestureRecognizer(() => part());
    g.handle({ type: 'down', id: 1, x: 100, y: 100 });
    g.handle({ type: 'down', id: 2, x: 200, y: 100 });
    expect(g.handle({ type: 'cancel', id: 2, x: 200, y: 100 })).toEqual([]);
    expect(g.handle({ type: 'move', id: 1, x: 400, y: 400 })).toEqual([]);
  });

  it('[REQ-EDT-03] fingers on the same spot give a neutral pinch, not NaN or Infinity', () => {
    const g = new GestureRecognizer(() => part());
    g.handle({ type: 'down', id: 1, x: 100, y: 100 });
    g.handle({ type: 'down', id: 2, x: 100, y: 100 }); // gap 0
    const a = pinchOf(g.handle({ type: 'move', id: 2, x: 140, y: 100 })); // gap 0 → 40
    expect(a.scale).toBe(1);
    expect(a.dx).toBeCloseTo(20);
    const b = pinchOf(g.handle({ type: 'move', id: 2, x: 180, y: 100 })); // gap 40 → 80
    expect(b.scale).toBeCloseTo(2);
    const c = pinchOf(g.handle({ type: 'move', id: 2, x: 100, y: 100 })); // gap 80 → 0
    expect(c.scale).toBe(1);
    const d = pinchOf(g.handle({ type: 'move', id: 2, x: 200, y: 100 })); // gap 0 → 100; the last non-zero gap was 80
    expect(d.scale).toBeCloseTo(1.25);
  });
});

describe('hitTestEditor', () => {
  const v = { cx: 4.5, cy: 10, zoom: 1 };
  const vp = { width: 844, height: 390 };

  it('[AG-01] handles of the selected part win over the part itself', () => {
    const c = course([fixed('rect', 4.5, 10, 2, 0.4, 0, 'p')]);
    const h = handlePositions(findPart(c, 'p')!, v, vp);
    expect(hitTestEditor(c, { kind: 'part', partId: 'p' }, v, vp, { x: h.rotate.x + 20, y: h.rotate.y })).toEqual({
      kind: 'handle', handle: 'rotate', partId: 'p',
    });
    expect(hitTestEditor(c, null, v, vp, { x: h.rotate.x, y: h.rotate.y })).toEqual({ kind: 'empty' });
  });

  it('[AG-01] a thin domino is hit from 8px away', () => {
    const c = course([free('rect', 4.5, 10, 0.15, 1.2, 0, [], 'd')]);
    const s = worldToScreen({ x: 4.5 + 0.075, y: 10 }, v, vp);
    expect(hitTestEditor(c, null, v, vp, { x: s.x + 8, y: s.y })).toEqual({ kind: 'part', partId: 'd' });
  });

  it('[AG-01] a thin domino is not hit from 14px away', () => {
    const c = course([free('rect', 4.5, 10, 0.15, 1.2, 0, [], 'd')]);
    const s = worldToScreen({ x: 4.5 + 0.075, y: 10 }, v, vp);
    expect(hitTestEditor(c, null, v, vp, { x: s.x + 14, y: s.y })).toEqual(empty);
  });

  it('[AG-01] the part tolerance is 10 screen px at any zoom', () => {
    const c = course([free('rect', 4.5, 10, 0.15, 1.2, 0, [], 'd')]);
    for (const zoom of [0.25, 1, 2]) {
      const view = { cx: 4.5, cy: 10, zoom };
      const s = worldToScreen({ x: 4.5 + 0.075, y: 10 }, view, vp);
      expect(hitTestEditor(c, null, view, vp, { x: s.x + 9, y: s.y })).toEqual({ kind: 'part', partId: 'd' });
      expect(hitTestEditor(c, null, view, vp, { x: s.x + 11, y: s.y })).toEqual(empty);
    }
  });

  it('[AG-01] each handle is hit within 28px and not beyond', () => {
    const c = course([fixed('rect', 4.5, 10, 2, 0.4, 0, 'p')]);
    const sel = { kind: 'part', partId: 'p' } as const;
    const h = handlePositions(findPart(c, 'p')!, v, vp);
    const centre = worldToScreen({ x: 4.5, y: 10 }, v, vp);
    // Probe in a direction that stays clear of the other handles: straight up for the trash and the rotate handle,
    // sideways away from the part for the corners (toward the centre, the probe would be inside the part, where the
    // part's centre competes with the corner).
    for (const id of ['trash', 'rotate', 'nw', 'ne', 'sw', 'se'] as const) {
      let dir = { x: 0, y: -1 };
      if (id !== 'trash' && id !== 'rotate') dir = { x: Math.sign(h[id].x - centre.x), y: 0 };
      const at = (d: number) => ({ x: h[id].x + dir.x * d, y: h[id].y + dir.y * d });
      expect(hitTestEditor(c, sel, v, vp, at(27))).toEqual({ kind: 'handle', handle: id, partId: 'p' });
      expect(hitTestEditor(c, sel, v, vp, at(29))).not.toMatchObject({ kind: 'handle' });
    }
  });

  it('[AG-01] only the selected part has handles, and a nail selection has none', () => {
    const c = course([fixed('rect', 4.5, 10, 2, 0.4, 0, 'p'), free('rect', 7, 6, 1, 0.5, 0, [], 'q')]);
    const h = handlePositions(findPart(c, 'p')!, v, vp);
    const at = { x: h.trash.x, y: h.trash.y };
    expect(hitTestEditor(c, { kind: 'part', partId: 'p' }, v, vp, at)).toEqual({ kind: 'handle', handle: 'trash', partId: 'p' });
    expect(hitTestEditor(c, { kind: 'part', partId: 'q' }, v, vp, at)).toEqual(empty);
    expect(hitTestEditor(c, { kind: 'nail', partId: 'p', index: 0 }, v, vp, at)).toEqual(empty);
    expect(hitTestEditor(c, null, v, vp, at)).toEqual(empty);
  });

  it('[AG-01] a selection whose part no longer exists has no handles', () => {
    const c = course([fixed('rect', 4.5, 10, 2, 0.4, 0, 'p')]);
    const h = handlePositions(findPart(c, 'p')!, v, vp);
    expect(hitTestEditor(c, { kind: 'part', partId: 'gone' }, v, vp, h.rotate)).toEqual(empty);
  });

  describe('the handle nearest to the touch wins', () => {
    // A small part: its handles sit close together, so one touch is within 28px of several of them.
    const c = course([fixed('rect', 4.5, 10, 0.2, 0.2, 0, 'p')]);
    const sel = { kind: 'part', partId: 'p' } as const;
    const h = handlePositions(findPart(c, 'p')!, v, vp);
    type P = { x: number; y: number };
    const dist = (a: P, b: P) => Math.hypot(a.x - b.x, a.y - b.y);
    const toward = (a: P, b: P, fromA: number): P => {
      const len = dist(a, b);
      return { x: a.x + ((b.x - a.x) / len) * fromA, y: a.y + ((b.y - a.y) / len) * fromA };
    };

    it('[AG-01] a touch nearer to the ne corner than to the trash resizes, though the trash is in range too', () => {
      const p = toward(h.ne, h.trash, 14);
      expect(dist(p, h.ne)).toBeLessThan(dist(p, h.trash));
      expect(dist(p, h.trash)).toBeLessThanOrEqual(28);
      expect(hitTestEditor(c, sel, v, vp, p)).toEqual({ kind: 'handle', handle: 'ne', partId: 'p' });
    });

    it('[AG-01] a touch nearer to the trash than to the ne corner deletes', () => {
      const p = toward(h.trash, h.ne, 14);
      expect(dist(p, h.trash)).toBeLessThan(dist(p, h.ne));
      expect(dist(p, h.ne)).toBeLessThanOrEqual(28);
      expect(hitTestEditor(c, sel, v, vp, p)).toEqual({ kind: 'handle', handle: 'trash', partId: 'p' });
    });

    it('[AG-01] a touch nearer to a corner than to the rotate handle resizes, and the mirror case rotates', () => {
      const nearNe = toward(h.ne, h.rotate, 14);
      expect(dist(nearNe, h.ne)).toBeLessThan(dist(nearNe, h.rotate));
      expect(dist(nearNe, h.rotate)).toBeLessThanOrEqual(28);
      expect(hitTestEditor(c, sel, v, vp, nearNe)).toMatchObject({ handle: 'ne' });
      const nearRotate = toward(h.rotate, h.ne, 14);
      expect(dist(nearRotate, h.rotate)).toBeLessThan(dist(nearRotate, h.ne));
      expect(dist(nearRotate, h.ne)).toBeLessThanOrEqual(28);
      expect(hitTestEditor(c, sel, v, vp, nearRotate)).toMatchObject({ handle: 'rotate' });
    });

    it('[AG-01] a touch nearer to the rotate handle than to the trash rotates', () => {
      const p = toward(h.rotate, h.trash, 14);
      expect(dist(p, h.rotate)).toBeLessThan(dist(p, h.trash));
      expect(dist(p, h.trash)).toBeLessThanOrEqual(28);
      expect(hitTestEditor(c, sel, v, vp, p)).toMatchObject({ handle: 'rotate' });
    });
  });

  describe('handles at exactly the same distance go in the order trash, rotate, nw, ne, sw, se', () => {
    // Numbers that are exact in floating point, so that the distances really are equal: a 360px-high canvas gives
    // 40px per u, so a 0.25u part has its corners 5 + 4 (selection padding) = 9px from the centre (400, 180).
    const exactVp = { width: 800, height: 360 };
    const exactView = { cx: 4.5, cy: 10, zoom: 1 };
    const c = course([fixed('rect', 4.5, 10, 0.25, 0.25, 0, 'p')]);
    const sel = { kind: 'part', partId: 'p' } as const;
    const centre = { x: 400, y: 180 };
    const h = handlePositions(findPart(c, 'p')!, exactView, exactVp);
    const at = (dx: number, dy: number) => ({ x: centre.x + dx, y: centre.y + dy });

    it('[AG-01] the handles sit where the numbers above say', () => {
      expect(h.ne).toEqual(at(9, -9));
      expect(h.nw).toEqual(at(-9, -9));
      expect(h.trash).toEqual(at(37, -37));
      expect(h.rotate).toEqual(at(0, -45));
    });

    it('[AG-01] a tie between the trash and the ne corner goes to the trash', () => {
      const p = at(23, -23); // 14*sqrt(2) = 19.8px from each; the rotate handle is 31.8px away
      expect(Math.hypot(p.x - h.ne.x, p.y - h.ne.y)).toBe(Math.hypot(p.x - h.trash.x, p.y - h.trash.y));
      expect(hitTestEditor(c, sel, exactView, exactVp, p)).toEqual({ kind: 'handle', handle: 'trash', partId: 'p' });
    });

    it('[AG-01] a tie between the rotate handle and the ne corner goes to the rotate handle', () => {
      const p = at(4.5, -27); // equally far from rotate and ne; nw is farther and the trash is out of range
      expect(Math.hypot(p.x - h.ne.x, p.y - h.ne.y)).toBe(Math.hypot(p.x - h.rotate.x, p.y - h.rotate.y));
      expect(hitTestEditor(c, sel, exactView, exactVp, p)).toEqual({ kind: 'handle', handle: 'rotate', partId: 'p' });
    });

    it('[AG-01] a tie between the nw and ne corners goes to nw', () => {
      const p = at(0, -9);
      expect(Math.hypot(p.x - h.ne.x, p.y - h.ne.y)).toBe(Math.hypot(p.x - h.nw.x, p.y - h.nw.y));
      expect(hitTestEditor(c, sel, exactView, exactVp, p)).toEqual({ kind: 'handle', handle: 'nw', partId: 'p' });
    });
  });

  it('[AG-01] among the four corners the nearest one wins', () => {
    const c = course([fixed('rect', 4.5, 10, 0.2, 0.2, 0, 'p')]);
    const sel = { kind: 'part', partId: 'p' } as const;
    const h = handlePositions(findPart(c, 'p')!, v, vp);
    // Corners of a tiny part are ~25px apart: a touch on sw is within range of nw, se and ne as well.
    expect(hitTestEditor(c, sel, v, vp, { x: h.sw.x + 1, y: h.sw.y + 1 })).toMatchObject({ handle: 'sw' });
    expect(hitTestEditor(c, sel, v, vp, { x: h.se.x - 1, y: h.se.y + 1 })).toMatchObject({ handle: 'se' });
    expect(hitTestEditor(c, sel, v, vp, { x: h.nw.x - 1, y: h.nw.y + 2 })).toMatchObject({ handle: 'nw' });
  });

  it('[AG-01] handles of a rotated part are hit where the renderer draws them', () => {
    const c = course([fixed('rect', 4.5, 10, 2, 0.4, 1.1, 'p')]);
    const sel = { kind: 'part', partId: 'p' } as const;
    const h = handlePositions(findPart(c, 'p')!, v, vp);
    expect(hitTestEditor(c, sel, v, vp, h.trash)).toEqual({ kind: 'handle', handle: 'trash', partId: 'p' });
    expect(hitTestEditor(c, sel, v, vp, h.rotate)).toEqual({ kind: 'handle', handle: 'rotate', partId: 'p' });
    expect(hitTestEditor(c, sel, v, vp, h.se)).toEqual({ kind: 'handle', handle: 'se', partId: 'p' });
  });

  it('[AG-01] a nail is hit within 28px of where it is drawn: converted from the part\'s local frame', () => {
    const nails = [{ x: 0.6, y: 0 }, { x: -0.6, y: 0 }];
    const d = free('rect', 4.5, 10, 1.6, 0.8, Math.PI / 2, nails, 'd'); // turned a quarter: the nails sit above and below the centre
    const c = course([d]);
    for (const [index, nail] of nails.entries()) {
      const s = worldToScreen(localToWorld(d, nail), v, vp);
      expect(hitTestEditor(c, null, v, vp, { x: s.x + 20, y: s.y })).toEqual({ kind: 'nail', partId: 'd', index });
      expect(hitTestEditor(c, null, v, vp, { x: s.x + 27, y: s.y })).toEqual({ kind: 'nail', partId: 'd', index });
      expect(hitTestEditor(c, null, v, vp, { x: s.x + 29, y: s.y })).not.toMatchObject({ kind: 'nail' });
    }
    // Where the nail would be if the part were not turned (to the side of the centre) is not a nail.
    const unturned = worldToScreen({ x: 4.5 + 0.6, y: 10 }, v, vp);
    expect(hitTestEditor(c, null, v, vp, unturned)).not.toMatchObject({ kind: 'nail' });
  });

  it('[AG-01] a nail beats the part it sits on, and a nail of an unselected part is hit', () => {
    const d = free('rect', 4.5, 10, 2, 1, 0, [{ x: 0.5, y: 0 }], 'd');
    const c = course([d]);
    const s = worldToScreen({ x: 5, y: 10 }, v, vp);
    expect(hitTestEditor(c, null, v, vp, s)).toEqual({ kind: 'nail', partId: 'd', index: 0 });
    expect(hitTestEditor(c, { kind: 'part', partId: 'other' }, v, vp, s)).toEqual({ kind: 'nail', partId: 'd', index: 0 });
  });

  it('[AG-01] a handle of the selected part beats a nail under it', () => {
    const base = free('rect', 4.5, 10, 2, 0.4, 0, [], 'd');
    const rotateAt = handlePositions(base, v, vp).rotate;
    // Put a nail exactly under the rotate handle.
    const d = { ...base, nails: [worldToLocal(base, screenToWorld(rotateAt, v, vp))] };
    const c = course([d]);
    expect(hitTestEditor(c, { kind: 'part', partId: 'd' }, v, vp, rotateAt)).toEqual({ kind: 'handle', handle: 'rotate', partId: 'd' });
    expect(hitTestEditor(c, null, v, vp, rotateAt)).toEqual({ kind: 'nail', partId: 'd', index: 0 });
  });

  it('[AG-01] the nearest of several nails wins', () => {
    const d = free('rect', 4.5, 10, 2, 1, 0, [{ x: -0.2, y: 0 }, { x: 0.2, y: 0 }, { x: 0.6, y: 0 }], 'd');
    const c = course([d]);
    const second = worldToScreen(localToWorld(d, d.nails[1]), v, vp);
    // 0.4u = 17px between neighbours: all three nails are in range of this point, the middle one is nearest.
    expect(hitTestEditor(c, null, v, vp, { x: second.x + 3, y: second.y })).toEqual({ kind: 'nail', partId: 'd', index: 1 });
    const third = worldToScreen(localToWorld(d, d.nails[2]), v, vp);
    expect(hitTestEditor(c, null, v, vp, { x: third.x - 3, y: third.y })).toEqual({ kind: 'nail', partId: 'd', index: 2 });
  });

  it('[AG-01] the nearest nail wins across different parts', () => {
    const a = free('rect', 4.5, 10, 2, 1, 0, [{ x: 0.3, y: 0 }], 'a');
    const b = free('rect', 4.5, 10.02, 2, 1, 0, [{ x: 0.5, y: 0 }], 'b');
    const c = course([a, b]);
    const sa = worldToScreen(localToWorld(a, a.nails[0]), v, vp);
    expect(hitTestEditor(c, null, v, vp, { x: sa.x, y: sa.y })).toEqual({ kind: 'nail', partId: 'a', index: 0 });
    const sb = worldToScreen(localToWorld(b, b.nails[0]), v, vp);
    expect(hitTestEditor(c, null, v, vp, { x: sb.x, y: sb.y })).toEqual({ kind: 'nail', partId: 'b', index: 0 });
  });

  it('[AG-01] the part on top (later in the list) wins where parts overlap', () => {
    const c = course([fixed('rect', 4.5, 10, 2, 1, 0, 'under'), fixed('circle', 4.5, 10, 1, 1, 0, 'over')]);
    expect(hitTestEditor(c, null, v, vp, worldToScreen({ x: 4.5, y: 10 }, v, vp))).toEqual({ kind: 'part', partId: 'over' });
    expect(hitTestEditor(c, null, v, vp, worldToScreen({ x: 5.4, y: 10 }, v, vp))).toEqual({ kind: 'part', partId: 'under' });
  });

  it('[AG-01] the start and goal markers can be hit', () => {
    const c = course([], { start: { x: 4.5, y: 2 }, goal: { x: 4.5, y: 20 } });
    const start = c.parts.find((p) => p.kind === 'start')!;
    const goal = c.parts.find((p) => p.kind === 'goal')!;
    const view = { cx: 4.5, cy: 2, zoom: 1 };
    expect(hitTestEditor(c, null, view, vp, worldToScreen(start, view, vp))).toEqual({ kind: 'part', partId: start.id });
    const view2 = { cx: 4.5, cy: 20, zoom: 1 };
    expect(hitTestEditor(c, null, view2, vp, worldToScreen(goal, view2, vp))).toEqual({ kind: 'part', partId: goal.id });
  });

  it('[AG-01] the start and goal markers have no handles: they can only be moved', () => {
    const c = course([], { start: { x: 4.5, y: 10 }, goal: { x: 4.5, y: 20 } });
    const start = c.parts.find((p) => p.kind === 'start')!;
    const sel = { kind: 'part', partId: start.id } as const;
    const h = handlePositions(start, v, vp);
    for (const id of ['trash', 'rotate', 'nw', 'ne', 'sw', 'se'] as const) {
      expect(hitTestEditor(c, sel, v, vp, h[id])).not.toMatchObject({ kind: 'handle' });
    }
    // A corner of the selection frame is within the part's tolerance: it moves the marker.
    expect(hitTestEditor(c, sel, v, vp, h.se)).toEqual({ kind: 'part', partId: start.id });
  });

  describe('a touch inside the selected part: its centre competes with the handles', () => {
    it('[AG-01] a touch at the centre of a tiny (0.2u) selected part moves it, though all four corners are in range', () => {
      const c = course([fixed('rect', 4.5, 10, 0.2, 0.2, 0, 'p')]);
      const sel = { kind: 'part', partId: 'p' } as const;
      const centre = worldToScreen({ x: 4.5, y: 10 }, v, vp);
      const h = handlePositions(findPart(c, 'p')!, v, vp);
      for (const id of ['nw', 'ne', 'sw', 'se'] as const) {
        expect(Math.hypot(h[id].x - centre.x, h[id].y - centre.y)).toBeLessThanOrEqual(28);
      }
      expect(hitTestEditor(c, sel, v, vp, centre)).toEqual({ kind: 'part', partId: 'p' });
    });

    it('[AG-01] a touch 3px inside the se corner of a large selected part resizes', () => {
      const c = course([fixed('rect', 4.5, 10, 4, 2, 0, 'p')]);
      const sel = { kind: 'part', partId: 'p' } as const;
      const corner = worldToScreen({ x: 6.5, y: 11 }, v, vp);
      expect(hitTestEditor(c, sel, v, vp, { x: corner.x - 3, y: corner.y - 3 })).toEqual({ kind: 'handle', handle: 'se', partId: 'p' });
    });

    it('[AG-01] a touch inside a selected part that is nearer to its centre than to any handle moves it', () => {
      const c = course([fixed('rect', 4.5, 10, 2, 0.4, 0, 'p')]);
      const sel = { kind: 'part', partId: 'p' } as const;
      const h = handlePositions(findPart(c, 'p')!, v, vp);
      const centre = worldToScreen({ x: 4.5, y: 10 }, v, vp);
      // 22px from the centre and 27px from the nw corner, inside the part.
      const len = Math.hypot(h.nw.x - centre.x, h.nw.y - centre.y);
      const p = { x: centre.x + ((h.nw.x - centre.x) / len) * 22, y: centre.y + ((h.nw.y - centre.y) / len) * 22 };
      expect(Math.hypot(p.x - h.nw.x, p.y - h.nw.y)).toBeLessThanOrEqual(28);
      expect(hitTestEditor(c, sel, v, vp, p)).toEqual({ kind: 'part', partId: 'p' });
    });

    it('[AG-01] a nail of a selected part is still hit where no handle is in range', () => {
      const d = free('rect', 4.5, 10, 4, 1, 0, [{ x: 0, y: 0 }], 'd'); // a seesaw nailed at its centre
      const c = course([d]);
      const centre = worldToScreen({ x: 4.5, y: 10 }, v, vp);
      expect(hitTestEditor(c, { kind: 'part', partId: 'd' }, v, vp, centre)).toEqual({ kind: 'nail', partId: 'd', index: 0 });
    });
  });

  it('[AG-01] empty space is empty', () => {
    const c = course([fixed('rect', 4.5, 10, 2, 0.4, 0, 'p')]);
    expect(hitTestEditor(c, null, v, vp, { x: 20, y: 20 })).toEqual(empty);
  });
});

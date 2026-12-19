import { describe, expect, it } from 'vitest';
import { HANDLE_EDGE_PX } from '../../src/config';
import { handlePositions } from '../../src/render/handles';
import {
  baseScale,
  clampView,
  explorableBounds,
  isOnScreen,
  screenToWorld,
  visibleSize,
  worldToScreen,
} from '../../src/render/view';
import { course, fixed } from '../helpers/courses';

// iPhone 14 Pro, landscape: the canvas area in CSS px.
const vp = { width: 844, height: 390 };
// courseBounds is x 77.6..82.4, y 2.6..30.1.
const c = course([fixed('rect', 80, 30, 2, 0.2)], { width: 160, height: 180, start: { x: 80, y: 3 }, goal: { x: 80, y: 21 } });

describe('view transforms', () => {
  it('[REQ-CRS-01] at zoom 1 one screen height (9u) is visible and the width follows the aspect ratio', () => {
    expect(baseScale(vp)).toBeCloseTo(390 / 9);
    const s = visibleSize(vp, 1);
    expect(s.h).toBeCloseTo(9);
    expect(s.w).toBeCloseTo((844 * 9) / 390);
  });

  it('zooming in shows less of the world', () => {
    const s = visibleSize(vp, 2);
    expect(s.h).toBeCloseTo(4.5);
    expect(s.w).toBeCloseTo((844 * 4.5) / 390);
  });

  it('the view centre maps to the middle of the canvas', () => {
    const s = worldToScreen({ x: 50, y: 20 }, { cx: 50, cy: 20, zoom: 1.7 }, vp);
    expect(s.x).toBeCloseTo(422);
    expect(s.y).toBeCloseTo(195);
  });

  it('screenToWorld inverts worldToScreen', () => {
    const v = { cx: 50, cy: 20, zoom: 1.7 };
    const s = worldToScreen({ x: 47, y: 25 }, v, vp);
    const w = screenToWorld(s, v, vp);
    expect(w.x).toBeCloseTo(47);
    expect(w.y).toBeCloseTo(25);
  });
});

describe('explorableBounds', () => {
  it('[REQ-CRS-02] the explorable area is the parts plus one screen on every side, inside the world', () => {
    const b = explorableBounds(c);
    expect(b.minX).toBeCloseTo(61.6);
    expect(b.maxX).toBeCloseTo(98.4);
    expect(b.minY).toBe(0);
    expect(b.maxY).toBeCloseTo(39.1);
  });

  it('[REQ-CRS-02] placing a part near the edge grows the explorable area', () => {
    expect(explorableBounds({ ...c, parts: [...c.parts, fixed('rect', 100, 30, 2, 0.2)] }).maxX).toBeCloseTo(117);
  });

  it('[REQ-CRS-02][REQ-CRS-03] the explorable area never leaves the world on any side', () => {
    const wide = { ...c, parts: [fixed('rect', 3, 175, 4, 0.2), fixed('rect', 157, 5, 4, 0.2)] };
    expect(explorableBounds(wide)).toEqual({ minX: 0, minY: 0, maxX: 160, maxY: 180 });
  });
});

describe('clampView', () => {
  const b = explorableBounds(c);

  it('[REQ-CRS-01][REQ-CRS-03] clampView keeps the view inside the explorable area and the zoom in range', () => {
    const v = clampView({ cx: 500, cy: -50, zoom: 9 }, vp, b, [0.25, 2]);
    const s = visibleSize(vp, 2);
    expect(v.zoom).toBe(2);
    expect(v.cx).toBeCloseTo(b.maxX - s.w / 2);
    expect(v.cy).toBeCloseTo(b.minY + s.h / 2);
  });

  it('[REQ-CRS-01] an axis where the view is larger than the area is centred on the area', () => {
    // The visible area is about 77.9u x 36u: wider than the 36.8u explorable width, shorter than its 39.1u height.
    const wide = clampView({ cx: 0, cy: 0, zoom: 0.25 }, vp, b, [0.25, 2]);
    expect(wide.cx).toBeCloseTo((b.minX + b.maxX) / 2);
    expect(wide.cy).toBeCloseTo(b.minY + 18);
  });

  it('the zoom is raised to the lower end of the range', () => {
    expect(clampView({ cx: 80, cy: 20, zoom: 0.01 }, vp, b, [0.25, 2]).zoom).toBe(0.25);
  });

  it('a view that is already inside is left alone', () => {
    const v = { cx: 80, cy: 20, zoom: 1 };
    expect(clampView(v, vp, b, [0.25, 2])).toEqual(v);
  });
});

describe('isOnScreen', () => {
  const v = { cx: 80, cy: 10, zoom: 1 };

  it('[REQ-ENV-04] only parts whose box touches the screen are drawn', () => {
    expect(isOnScreen({ minX: 79, minY: 9, maxX: 81, maxY: 11 }, v, vp)).toBe(true);
    expect(isOnScreen({ minX: 120, minY: 9, maxX: 121, maxY: 11 }, v, vp)).toBe(false);
  });

  it('[REQ-ENV-04] a box exactly touching the screen edge counts as on screen', () => {
    const s = visibleSize(vp, 1);
    const right = v.cx + s.w / 2;
    expect(isOnScreen({ minX: right, minY: 9, maxX: right + 1, maxY: 11 }, v, vp)).toBe(true);
    expect(isOnScreen({ minX: right + 0.01, minY: 9, maxX: right + 1, maxY: 11 }, v, vp)).toBe(false);
    const top = v.cy - s.h / 2;
    expect(isOnScreen({ minX: 79, minY: top - 1, maxX: 81, maxY: top }, v, vp)).toBe(true);
    expect(isOnScreen({ minX: 79, minY: top - 1, maxX: 81, maxY: top - 0.01 }, v, vp)).toBe(false);
  });

  it('[REQ-ENV-04] a box larger than the screen that covers it is on screen', () => {
    expect(isOnScreen({ minX: 0, minY: 0, maxX: 160, maxY: 180 }, v, vp)).toBe(true);
  });
});

describe('handlePositions', () => {
  const v = { cx: 4.5, cy: 10, zoom: 1 };

  it('[REQ-EDT-03] the rotate handle sits 36px above the top centre and the trash beyond the top-right corner', () => {
    const h = handlePositions(fixed('rect', 4.5, 10, 2, 1.4), v, vp);
    const top = worldToScreen({ x: 4.5, y: 9.3 }, v, vp);
    expect(h.rotate.x).toBeCloseTo(top.x);
    expect(top.y - 4 - h.rotate.y).toBeCloseTo(36);
    expect(h.trash.x).toBeGreaterThan(h.ne.x);
    expect(h.trash.y).toBeLessThan(h.ne.y);
  });

  it('[REQ-EDT-03] the four corners are the selection frame: the outline grown by 4px on every side', () => {
    const h = handlePositions(fixed('rect', 4.5, 10, 2, 1.4), v, vp);
    const s = baseScale(vp);
    expect(h.ne.x - h.nw.x).toBeCloseTo(2 * s + 8);
    expect(h.se.y - h.ne.y).toBeCloseTo(1.4 * s + 8);
    expect(h.nw.y).toBeCloseTo(h.ne.y);
    expect(h.nw.x).toBeCloseTo(h.sw.x);
    expect((h.nw.x + h.ne.x) / 2).toBeCloseTo(worldToScreen({ x: 4.5, y: 10 }, v, vp).x);
  });

  it('[REQ-EDT-03] the handles turn with the part, so the rotate handle stays above its local top', () => {
    const quarter = fixed('rect', 4.5, 10, 2, 1.4, Math.PI / 2);
    const h = handlePositions(quarter, v, vp);
    const centre = worldToScreen({ x: 4.5, y: 10 }, v, vp);
    // Turned a quarter clockwise, local "up" points to the right on screen.
    expect(h.rotate.y).toBeCloseTo(centre.y);
    expect(h.rotate.x - centre.x).toBeCloseTo(0.7 * baseScale(vp) + 4 + 36);
  });

  it('[REQ-EDT-03] the handles keep their distance from each other at every angle', () => {
    const straight = handlePositions(fixed('rect', 4.5, 10, 0.3, 0.3), v, vp);
    const turned = handlePositions(fixed('rect', 4.5, 10, 0.3, 0.3, 1.1), v, vp);
    const gap = (h: typeof straight): number => Math.hypot(h.trash.x - h.rotate.x, h.trash.y - h.rotate.y);
    expect(gap(turned)).toBeCloseTo(gap(straight));
  });

  describe('near the edge of the canvas', () => {
    // iPhone 14 Pro, portrait: 9u wide at zoom 1, so x 75.5..84.5 is on screen.
    const tall = { width: 390, height: 600 };
    const seen = { cx: 80, cy: 10, zoom: 1 };
    const inside = (p: { x: number; y: number }): void => {
      expect(p.x).toBeGreaterThanOrEqual(HANDLE_EDGE_PX);
      expect(p.x).toBeLessThanOrEqual(tall.width - HANDLE_EDGE_PX);
      expect(p.y).toBeGreaterThanOrEqual(HANDLE_EDGE_PX);
      expect(p.y).toBeLessThanOrEqual(tall.height - HANDLE_EDGE_PX);
    };

    it('[REQ-EDT-03] keeps 🗑 and ↻ inside the canvas when the part is at the edge', () => {
      const parts = [
        fixed('rect', 84, 10, 2, 1.4), // at the right edge: 🗑 would be 75px past it
        fixed('rect', 76, 10, 2, 1.4), // at the left edge
        fixed('rect', 80, 4.2, 2, 1.4), // at the top: ↻ and 🗑 would be above the screen
        fixed('rect', 84, 4.2, 2, 1.4, 0.7), // in the top-right corner, turned
        fixed('circle', 85, 3, 0.6, 0.6), // small, partly off screen
      ];
      for (const part of parts) {
        const h = handlePositions(part, seen, tall);
        inside(h.rotate);
        inside(h.trash);
      }
    });

    it('[REQ-EDT-03] the four corners are not pulled in: they keep the frame, even off screen', () => {
      const part = fixed('rect', 84, 10, 2, 1.4);
      const h = handlePositions(part, seen, tall);
      const c = worldToScreen(part, seen, tall);
      const s = baseScale(tall);
      expect(h.ne.x).toBeCloseTo(c.x + 1 * s + 4);
      expect(h.ne.y).toBeCloseTo(c.y - 0.7 * s - 4);
      expect(h.sw.x).toBeCloseTo(c.x - 1 * s - 4);
      expect(h.se.y).toBeCloseTo(c.y + 0.7 * s + 4);
      expect(h.ne.x).toBeGreaterThan(tall.width - HANDLE_EDGE_PX); // the frame itself does run off the right edge
    });

    it('[REQ-EDT-03] a part with room around it keeps ↻ and 🗑 exactly where the frame puts them', () => {
      const part = fixed('rect', 80, 10, 2, 1.4);
      const h = handlePositions(part, seen, tall);
      const c = worldToScreen(part, seen, tall);
      const s = baseScale(tall);
      expect(h.rotate.x).toBeCloseTo(c.x);
      expect(h.rotate.y).toBeCloseTo(c.y - 0.7 * s - 4 - 36);
      expect(h.trash.x).toBeCloseTo(c.x + 1 * s + 4 + 28);
      expect(h.trash.y).toBeCloseTo(c.y - 0.7 * s - 4 - 28);
    });
  });

  describe('the minimum selection frame', () => {
    const phone = { width: 558, height: 360 };
    const open = { cx: 80, cy: 10, zoom: 0.415 }; // 16.6px per u

    it('[AG-01] a part smaller than the minimum gets a frame 28px from its centre on each axis, with ↻ and 🗑 placed from it', () => {
      const h = handlePositions(fixed('circle', 80, 10, 0.6, 0.6), open, phone); // 10px across
      const c = worldToScreen({ x: 80, y: 10 }, open, phone);
      expect(h.nw).toMatchObject({ x: expect.closeTo(c.x - 28), y: expect.closeTo(c.y - 28) });
      expect(h.se).toMatchObject({ x: expect.closeTo(c.x + 28), y: expect.closeTo(c.y + 28) });
      expect(h.rotate).toMatchObject({ x: expect.closeTo(c.x), y: expect.closeTo(c.y - 28 - 36) });
      expect(h.trash).toMatchObject({ x: expect.closeTo(c.x + 28 + 28), y: expect.closeTo(c.y - 28 - 28) });
    });

    it('[AG-01] the minimum is per axis, in the part\'s own frame: a long thin plank keeps its length and gets 28px of height', () => {
      const h = handlePositions(fixed('rect', 80, 10, 9, 0.25), open, phone); // 150px long, 4px thick
      const c = worldToScreen({ x: 80, y: 10 }, open, phone);
      expect(h.ne.x - c.x).toBeCloseTo(4.5 * 16.6 + 4); // unchanged along its length
      expect(c.y - h.ne.y).toBeCloseTo(28); // the minimum across it
      const turned = handlePositions(fixed('rect', 80, 10, 9, 0.25, Math.PI / 2), open, phone);
      expect(turned.ne.x - c.x).toBeCloseTo(28); // turned a quarter: the 28px is now sideways
      expect(turned.se.y - c.y).toBeCloseTo(4.5 * 16.6 + 4);
    });

    it('[AG-01] a part larger than the minimum on both axes has exactly the positions it had before the minimum existed', () => {
      const big = fixed('rect', 4.5, 10, 4, 2, 0.3); // in the middle of the screen: no handle needs to be pulled in
      const h = handlePositions(big, v, vp);
      const c = worldToScreen(big, v, vp);
      const s = baseScale(vp);
      const halfW = 2 * s + 4;
      const halfH = 1 * s + 4;
      const at = (x: number, y: number) => ({ x: c.x + Math.cos(0.3) * x - Math.sin(0.3) * y, y: c.y + Math.sin(0.3) * x + Math.cos(0.3) * y });
      for (const [id, expected] of [
        ['nw', at(-halfW, -halfH)], ['ne', at(halfW, -halfH)], ['sw', at(-halfW, halfH)], ['se', at(halfW, halfH)],
        ['rotate', at(0, -halfH - 36)], ['trash', at(halfW + 28, -halfH - 28)],
      ] as const) {
        expect(h[id].x).toBeCloseTo(expected.x);
        expect(h[id].y).toBeCloseTo(expected.y);
      }
    });
  });
});

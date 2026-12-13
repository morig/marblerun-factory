import { describe, expect, it } from 'vitest';
import {
  CAMERA_LOOKAHEAD,
  CAMERA_LOOKAHEAD_MAX,
  GOAL_HOLD_SECONDS,
  MANUAL_CAMERA_TIMEOUT,
  RACE_ZOOM,
} from '../../src/config';
import { RaceCamera } from '../../src/race/camera';
import type { CameraFrame } from '../../src/race/camera';
import { baseScale, clampView, screenToWorld, visibleSize } from '../../src/render/view';
import type { Viewport } from '../../src/render/view';

const vp: Viewport = { width: 844, height: 390 };
const B = { minX: 0, minY: 0, maxX: 160, maxY: 180 };
const ms = (pts: [number, number][], active = true) => pts.map(([x, y]) => ({ x, y, vx: 0, vy: 0, active }));
const f = (marbles: CameraFrame['marbles'], firstFinishSeen = false): CameraFrame => ({
  marbles,
  goal: { x: 80, y: 170 },
  firstFinishSeen,
});
/** A legal starting view: the closest zoom, at the top of the world. */
const START = { cx: 80, cy: 9, zoom: RACE_ZOOM[1] };
const mk = () => new RaceCamera(vp, B, START);

describe('RaceCamera', () => {
  it('[REQ-RAC-02] the race shows twice the width and height it used to: 2 to 4 screens tall (zoom 0.5 down to 0.25)', () => {
    expect(RACE_ZOOM).toEqual([0.25, 0.5]);
    expect(visibleSize(vp, RACE_ZOOM[1]).h).toBeCloseTo(18, 9); // closest: 2 screens (was 1)
    expect(visibleSize(vp, RACE_ZOOM[0]).h).toBeCloseTo(36, 9); // widest: 4 screens (was 2)
    // the race starts at the closest view
    expect(mk().view.zoom).toBe(RACE_ZOOM[1]);
  });

  it('[REQ-RAC-02] frames every active marble in both directions', () => {
    const t = mk().target(f(ms([[70, 10], [95, 20]])));
    const s = visibleSize(vp, t.zoom);
    expect(t.cx - s.w / 2).toBeLessThanOrEqual(70);
    expect(t.cx + s.w / 2).toBeGreaterThanOrEqual(95);
    expect(t.cy - s.h / 2).toBeLessThanOrEqual(10);
    expect(t.cy + s.h / 2).toBeGreaterThanOrEqual(20);
    expect(t.zoom).toBeLessThan(1);
  });

  it('[REQ-RAC-02] finished or out marbles are ignored', () => {
    const t = mk().target(f([...ms([[80, 12], [82, 14]]), ...ms([[20, 160]], false)]));
    expect(t.cx).toBeCloseTo(81, 0);
    expect(t.cy).toBeCloseTo(13, 0);
  });

  it('[REQ-RAC-02] when the marbles spread too far it frames the largest cluster', () => {
    const cam = mk();
    const t = cam.target(f(ms([[80, 20], [81, 21], [82, 22], [83, 23], [84, 24], [20, 120], [21, 121], [22, 122]])));
    expect(t.zoom).toBe(RACE_ZOOM[0]);
    expect(t.cx).toBeGreaterThan(70);
    expect(t.cy).toBeLessThan(40);
    // 同数なら先へ進んだ側
    expect(
      cam.target(f(ms([[80, 20], [81, 21], [82, 22], [83, 23], [20, 120], [21, 121], [22, 122], [23, 123]]))).cy,
    ).toBeGreaterThan(100);
  });

  it('[REQ-RAC-02] with no active marble the target is the current view', () => {
    const cam = mk();
    const t = cam.target(f(ms([[80, 40]], false)));
    expect(t).toEqual(START);
  });

  it('[REQ-RAC-02] a cluster that fits the minimum-zoom window is framed whole, not cut at the marble-centred window', () => {
    const cam = mk();
    const inView = (t: { cx: number; cy: number; zoom: number }, pts: [number, number][]) => {
      const s = visibleSize(vp, t.zoom);
      for (const [x, y] of pts) {
        expect(x).toBeGreaterThanOrEqual(t.cx - s.w / 2);
        expect(x).toBeLessThanOrEqual(t.cx + s.w / 2);
        expect(y).toBeGreaterThanOrEqual(t.cy - s.h / 2);
        expect(y).toBeLessThanOrEqual(t.cy + s.h / 2);
      }
    };
    // 縦に 34u 離れた 2 個: 余白つきでは最も引いた zoom にも入らないが、窓（縦 36u）には両方入る
    const pair: [number, number][] = [[80, 60], [80, 94]];
    const tp = cam.target(f(ms(pair)));
    expect(tp.zoom).toBe(RACE_ZOOM[0]);
    inView(tp, pair);
    // 横に 76u 離れた 2 個（窓の横は約 78u）
    const wide: [number, number][] = [[40, 60], [116, 60]];
    const tw = cam.target(f(ms(wide)));
    expect(tw.zoom).toBe(RACE_ZOOM[0]);
    inView(tw, wide);
    // 34u に散らばった 4 個と、遠くの 1 個
    const four: [number, number][] = [[80, 60], [80, 72], [80, 84], [80, 94]];
    const t4 = cam.target(f(ms([...four, [80, 170]])));
    expect(t4.zoom).toBe(RACE_ZOOM[0]);
    inView(t4, four);
    expect(t4.cy).toBeLessThan(100);
  });

  it('[REQ-RAC-02] the target does not lurch when the spread passes the minimum-zoom limit', () => {
    const cam = mk();
    const vertical = (spread: number) => cam.target(f(ms([[80, 60], [80, 60 + spread]])));
    // 余白（両側 1.5u）つきで最も引いた窓（縦 36u・横約 77.9u）に入らなくなる境目の前後
    expect(Math.abs(vertical(33.1).cy - vertical(32.9).cy)).toBeLessThan(0.5);
    const horizontal = (spread: number) => cam.target(f(ms([[40, 60], [40 + spread, 60]])));
    expect(Math.abs(horizontal(75.0).cx - horizontal(74.8).cx)).toBeLessThan(0.5);
  });

  it('[REQ-RAC-11] the camera looks ahead in the direction the marbles move', () => {
    const cam = mk();
    const still = cam.target(f(ms([[80, 50]])));
    const moving = cam.target(f([{ x: 80, y: 50, vx: 20, vy: 0, active: true }]));
    expect(moving.cx - still.cx).toBeCloseTo(
      Math.min(20 * CAMERA_LOOKAHEAD, visibleSize(vp, moving.zoom).w * CAMERA_LOOKAHEAD_MAX),
      3,
    );
    expect(moving.cy).toBeCloseTo(still.cy, 6);
  });

  it('[REQ-RAC-11] the look-ahead is the mean velocity of the framed marbles, per axis, and shifts backwards too', () => {
    const cam = mk();
    const m = (x: number, y: number, vx: number, vy: number, active = true) => ({ x, y, vx, vy, active });
    const base = cam.target(f([m(80, 50, 0, 0), m(81, 50, 0, 0)]));
    const t = cam.target(f([m(80, 50, -4, 10), m(81, 50, -2, 10), m(81, 50, 99, 99, false)]));
    const size = visibleSize(vp, t.zoom);
    expect(t.cx - base.cx).toBeCloseTo(Math.max(-3 * CAMERA_LOOKAHEAD, -size.w * CAMERA_LOOKAHEAD_MAX), 3);
    expect(t.cy - base.cy).toBeCloseTo(Math.min(10 * CAMERA_LOOKAHEAD, size.h * CAMERA_LOOKAHEAD_MAX), 3);
  });

  it('[REQ-RAC-03] holds on the goal for 2 s after the first finish', () => {
    const cam = mk();
    cam.update(1, f(ms([[80, 40]]), true));
    expect(cam.mode).toBe('goal');
    const g = cam.target(f(ms([[80, 40]]), true));
    const want = clampView({ cx: 80, cy: 170, zoom: 1 }, vp, B, RACE_ZOOM);
    expect(g.cx).toBeCloseTo(want.cx, 3);
    expect(g.cy).toBeCloseTo(want.cy, 3);
    cam.update(1.1, f(ms([[80, 40]]), true));
    expect(cam.mode).toBe('auto');
  });

  it('[REQ-RAC-03] the goal hold happens once per race', () => {
    const cam = mk();
    cam.update(1, f(ms([[80, 40]]), true));
    cam.update(1.1, f(ms([[80, 40]]), true));
    expect(cam.mode).toBe('auto');
    cam.update(0.1, f(ms([[80, 40]]), true));
    expect(cam.mode).toBe('auto');
  });

  it('[REQ-RAC-03][REQ-RAC-04] a manual touch during the goal hold takes over and uses up the hold', () => {
    const cam = mk();
    cam.update(0.5, f(ms([[80, 40]]), true));
    expect(cam.mode).toBe('goal');
    cam.manualPan(10, 0);
    expect(cam.mode).toBe('manual');
    cam.update(MANUAL_CAMERA_TIMEOUT + 0.1, f(ms([[80, 40]]), true));
    expect(cam.mode).toBe('auto');
    cam.update(0.1, f(ms([[80, 40]]), true));
    expect(cam.mode).toBe('auto');
  });

  it('[REQ-RAC-04][AG-04] a manual pan takes over and auto returns after 3 s without touch', () => {
    const cam = mk();
    cam.manualPan(0, -100);
    expect(cam.mode).toBe('manual');
    cam.update(2.9, f(ms([[80, 40]])));
    expect(cam.mode).toBe('manual');
    cam.update(0.2, f(ms([[80, 40]])));
    expect(cam.mode).toBe('auto');
  });

  it('[REQ-RAC-04] a new touch restarts the 3 s timer and update does not move the view while manual', () => {
    const cam = mk();
    cam.manualPan(0, -100);
    const moved = cam.view;
    cam.update(2, f(ms([[80, 100]])));
    expect(cam.view).toEqual(moved);
    cam.manualPan(0, 10);
    cam.update(2, f(ms([[80, 100]])));
    expect(cam.mode).toBe('manual');
    cam.update(1, f(ms([[80, 100]])));
    expect(cam.mode).toBe('auto');
  });

  it('[REQ-RAC-04] manual pan moves the content with the finger and stays inside the bounds', () => {
    const cam = new RaceCamera(vp, B, { cx: 80, cy: 90, zoom: RACE_ZOOM[1] });
    const s = baseScale(vp) * RACE_ZOOM[1];
    cam.manualPan(s * 2, -s * 3); // 指を右へ 2u、上へ 3u → 中身が追従 → 中心は左へ 2u、下へ 3u
    expect(cam.view.cx).toBeCloseTo(78, 6);
    expect(cam.view.cy).toBeCloseTo(93, 6);
    cam.manualPan(-1e6, 1e6);
    const size = visibleSize(vp, cam.view.zoom);
    expect(cam.view.cx + size.w / 2).toBeCloseTo(B.maxX, 6);
    expect(cam.view.cy - size.h / 2).toBeCloseTo(B.minY, 6);
  });

  it('[REQ-RAC-04] manual pinch zooms around the pinch point and stays within the race zoom', () => {
    const cam = new RaceCamera(vp, B, { cx: 80, cy: 90, zoom: RACE_ZOOM[1] });
    const center = { x: 600, y: 100 };
    const before = screenToWorld(center, cam.view, vp);
    cam.manualPinch(0.7, center);
    expect(cam.mode).toBe('manual');
    expect(cam.view.zoom).toBeCloseTo(RACE_ZOOM[1] * 0.7, 6);
    const after = screenToWorld(center, cam.view, vp);
    expect(after.x).toBeCloseTo(before.x, 6);
    expect(after.y).toBeCloseTo(before.y, 6);
    cam.manualPinch(0.01, center);
    expect(cam.view.zoom).toBe(RACE_ZOOM[0]);
    cam.manualPinch(100, center);
    expect(cam.view.zoom).toBe(RACE_ZOOM[1]);
  });

  it('update eases toward the target instead of jumping', () => {
    const cam = mk();
    const v = cam.update(1 / 60, f(ms([[100, 60]])));
    const t = cam.target(f(ms([[100, 60]])));
    expect(v.cx).toBeGreaterThan(80);
    expect(v.cx).toBeLessThan(t.cx);
    expect(v.cy).toBeGreaterThan(START.cy);
    expect(v.cy).toBeLessThan(t.cy);
  });

  it('update converges to the target', () => {
    const cam = mk();
    for (let i = 0; i < 300; i++) cam.update(1 / 60, f(ms([[100, 60]])));
    const t = cam.target(f(ms([[100, 60]])));
    expect(cam.view.cx).toBeCloseTo(t.cx, 3);
    expect(cam.view.cy).toBeCloseTo(t.cy, 3);
  });

  describe('non-finite input never poisons the camera', () => {
    const finiteView = (v: { cx: number; cy: number; zoom: number }) => {
      expect(Number.isFinite(v.cx)).toBe(true);
      expect(Number.isFinite(v.cy)).toBe(true);
      expect(Number.isFinite(v.zoom)).toBe(true);
    };
    const init = START;

    it('[AG-04] a degenerate viewport at construction keeps the initial view, and update never makes it NaN', () => {
      for (const bad of [{ width: 0, height: 0 }, { width: 844, height: 0 }, { width: 0, height: 390 }]) {
        const cam = new RaceCamera(bad, B, init);
        expect(cam.view).toEqual(init);
        cam.update(1 / 60, f(ms([[100, 60]])));
        cam.manualPan(10, 10);
        cam.manualPinch(0.8, { x: 10, y: 10 });
        finiteView(cam.view);
        finiteView(cam.target(f(ms([[100, 60]]))));
      }
    });

    it('[AG-04] a non-finite or negative dt counts as zero', () => {
      for (const dt of [NaN, Infinity, -1, -Infinity]) {
        const cam = mk();
        const before = cam.view;
        cam.update(dt, f(ms([[100, 60]])));
        expect(cam.view).toEqual(before);
        cam.update(dt, f(ms([[100, 60]]), true));
        expect(cam.mode).toBe('goal');
        cam.update(GOAL_HOLD_SECONDS, f(ms([[100, 60]]), true));
        expect(cam.mode).toBe('auto');
      }
    });

    it('[REQ-RAC-04][AG-04] a NaN dt cannot freeze the manual timer', () => {
      const cam = mk();
      cam.manualPan(0, -50);
      cam.update(NaN, f(ms([[80, 40]])));
      expect(cam.mode).toBe('manual');
      cam.update(MANUAL_CAMERA_TIMEOUT, f(ms([[80, 40]])));
      expect(cam.mode).toBe('auto');
    });

    it('[REQ-RAC-02][AG-04] a marble with a non-finite position is skipped, and the camera recovers', () => {
      const cam = mk();
      const good = cam.target(f(ms([[100, 60]])));
      const bad = f([
        ...ms([[100, 60]]),
        { x: NaN, y: 30, vx: 0, vy: 0, active: true },
        { x: 20, y: Infinity, vx: 0, vy: 0, active: true },
      ]);
      expect(cam.target(bad)).toEqual(good);
      cam.update(1 / 60, bad);
      finiteView(cam.view);
      for (let i = 0; i < 300; i++) cam.update(1 / 60, f(ms([[100, 60]])));
      expect(cam.view.cx).toBeCloseTo(good.cx, 3);
      expect(cam.view.cy).toBeCloseTo(good.cy, 3);
    });

    it('[REQ-RAC-02][AG-04] only non-finite marbles means no active marble: the view stays', () => {
      const cam = mk();
      expect(cam.target(f([{ x: NaN, y: NaN, vx: 0, vy: 0, active: true }]))).toEqual(init);
    });

    it('[REQ-RAC-11][AG-04] a non-finite velocity counts as zero for the look-ahead', () => {
      const cam = mk();
      const still = cam.target(f(ms([[80, 50]])));
      const t = cam.target(f([{ x: 80, y: 50, vx: NaN, vy: Infinity, active: true }]));
      expect(t).toEqual(still);
    });

    it('[AG-04] a non-finite goal does not move the camera', () => {
      const cam = mk();
      cam.update(0.1, { marbles: ms([[80, 40]]), goal: { x: NaN, y: NaN }, firstFinishSeen: true });
      expect(cam.mode).toBe('goal');
      finiteView(cam.view);
      finiteView(cam.target({ marbles: [], goal: { x: NaN, y: 1 }, firstFinishSeen: true }));
    });

    it('[REQ-RAC-04][AG-04] a non-finite or non-positive pinch scale is ignored', () => {
      for (const scale of [NaN, Infinity, 0, -1]) {
        const cam = new RaceCamera(vp, B, { cx: 80, cy: 90, zoom: 0.4 });
        const before = cam.view;
        cam.manualPinch(scale, { x: 400, y: 200 });
        expect(cam.view).toEqual(before);
        expect(cam.mode).toBe('auto');
      }
      const cam = mk();
      cam.manualPinch(0.8, { x: NaN, y: 200 });
      expect(cam.mode).toBe('auto');
      finiteView(cam.view);
    });

    it('[REQ-RAC-04][AG-04] a non-finite pan delta is ignored', () => {
      const cam = mk();
      cam.manualPan(NaN, 5);
      cam.manualPan(5, Infinity);
      expect(cam.view).toEqual(init);
      expect(cam.mode).toBe('auto');
    });
  });
});

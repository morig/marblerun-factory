import { describe, expect, it } from 'vitest';
import {
  CAMERA_LOOKAHEAD,
  CAMERA_LOOKAHEAD_MAX,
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
const mk = () => new RaceCamera(vp, B, { cx: 80, cy: 8, zoom: 1 });

describe('RaceCamera', () => {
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
    expect(t.zoom).toBe(0.5);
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
    expect(t).toEqual({ cx: 80, cy: 8, zoom: 1 });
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
    const cam = new RaceCamera(vp, B, { cx: 80, cy: 90, zoom: 1 });
    const s = baseScale(vp);
    cam.manualPan(s * 2, -s * 3); // 指を右へ 2u、上へ 3u → 中身が追従 → 中心は左へ 2u、下へ 3u
    expect(cam.view.cx).toBeCloseTo(78, 6);
    expect(cam.view.cy).toBeCloseTo(93, 6);
    cam.manualPan(-1e6, 1e6);
    const size = visibleSize(vp, cam.view.zoom);
    expect(cam.view.cx + size.w / 2).toBeCloseTo(B.maxX, 6);
    expect(cam.view.cy - size.h / 2).toBeCloseTo(B.minY, 6);
  });

  it('[REQ-RAC-04] manual pinch zooms around the pinch point and stays within the race zoom', () => {
    const cam = new RaceCamera(vp, B, { cx: 80, cy: 90, zoom: 1 });
    const center = { x: 600, y: 100 };
    const before = screenToWorld(center, cam.view, vp);
    cam.manualPinch(0.7, center);
    expect(cam.mode).toBe('manual');
    expect(cam.view.zoom).toBeCloseTo(0.7, 6);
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
    expect(v.cy).toBeGreaterThan(8);
    expect(v.cy).toBeLessThan(t.cy);
  });

  it('update converges to the target', () => {
    const cam = mk();
    for (let i = 0; i < 300; i++) cam.update(1 / 60, f(ms([[100, 60]])));
    const t = cam.target(f(ms([[100, 60]])));
    expect(cam.view.cx).toBeCloseTo(t.cx, 3);
    expect(cam.view.cy).toBeCloseTo(t.cy, 3);
  });
});

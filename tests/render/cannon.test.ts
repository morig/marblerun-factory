// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CANNON_CHARGE_SECONDS, CANNON_PATH, LOOK, MARBLE_RADIUS } from '../../src/config';
import type { ForcePart, Vec2 } from '../../src/model/types';
import { cannonMuzzlePoint } from '../../src/physics/forces';
import { cannonPathsFor, cannonShake, Renderer, type MarbleDraw, type Scene } from '../../src/render/renderer';
import { drawPartBody, type Textures } from '../../src/render/textures';
import { viewScale, worldToScreen } from '../../src/render/view';
import { cannonPath } from '../../src/sim/ghosts';
import { recordingContext, useRecordingCanvas, type CanvasCall } from '../helpers/canvas';
import { course, fixed, force, free } from '../helpers/courses';

afterEach(() => {
  vi.restoreAllMocks();
});

/** Draws a cannon of the given size in its local frame and returns the calls. */
function drawCannon(w: number, h: number) {
  const { ctx, calls } = recordingContext();
  const part: ForcePart = { ...force('cannon', 0, 0, 0, 'c'), w, h };
  drawPartBody(ctx, part, {} as Textures, 40);
  const nums = (name: string) => calls.filter((c) => c.name === name).map((c) => c.args as number[]);
  return { tube: nums('roundRect'), muzzle: nums('ellipse'), hub: nums('arc') };
}

describe('the cannon drawing', () => {
  const eps = 1e-9;

  it('[REQ-PRT-07] the muzzle and the axle stay inside the tube at any size, without overlapping', () => {
    for (const [w, h] of [[1.2, 0.5], [0.5, 0.5], [0.2, 0.2], [9, 0.2], [0.3, 1], [0.2, 9]]) {
      const { tube, muzzle, hub } = drawCannon(w, h);
      const [[tx, ty, tw, th, corner]] = tube;
      expect([tx, ty, tw, th]).toEqual([-w / 2, -h / 2, w, h]);
      expect(corner).toBeLessThanOrEqual(Math.min(w, h) / 2 + eps);

      const [[mx, my, rx, ry]] = muzzle;
      expect(mx + rx).toBeLessThanOrEqual(w / 2 + eps);
      expect(mx - rx).toBeGreaterThanOrEqual(-w / 2 - eps);
      expect(Math.abs(my) + ry).toBeLessThanOrEqual(h / 2 + eps);

      const [[ax, ay, r]] = hub;
      expect(r).toBeGreaterThan(0);
      expect(ax - r).toBeGreaterThanOrEqual(-w / 2 - eps);
      expect(ax + r).toBeLessThanOrEqual(mx - rx + eps); // the axle sits behind the muzzle
      expect(Math.abs(ay) + r).toBeLessThanOrEqual(h / 2 + eps);
    }
  });

  it('[REQ-PRT-07] the default cannon looks as before', () => {
    const { tube, muzzle, hub } = drawCannon(1.2, 0.5);
    expect(tube[0][4]).toBeCloseTo(0.5 * 0.3);
    expect(muzzle[0].slice(0, 4).map((n) => +n.toFixed(6))).toEqual([0.6 - 0.5 * 0.15, 0, 0.5 * 0.12, 0.5 * 0.38]);
    expect(hub[0].slice(0, 3).map((n) => +n.toFixed(6))).toEqual([-0.6 + 0.25, 0, 0.5 * 0.32]);
  });
});

describe('the charging cannon (DES-15)', () => {
  it('[REQ-PRT-07] the charging cannon shakes more as the charge builds and not at all before', () => {
    expect(LOOK.cannon.shake).toBe(0.04); expect(LOOK.cannon.shakeHz).toBe(14);
    for (const t of [0, 0.01, 0.123, 0.4]) expect(cannonShake(0, t) === 0).toBe(true); // no charge, no shake
    const peak = 1 / (4 * LOOK.cannon.shakeHz); // a quarter of a period: the sine is at its top
    expect(cannonShake(1, peak)).toBeCloseTo(LOOK.cannon.shake, 9);
    expect(cannonShake(0.5, peak)).toBeCloseTo(LOOK.cannon.shake / 2, 9);
    expect(cannonShake(0.25, peak)).toBeLessThan(cannonShake(0.5, peak));
    expect(cannonShake(1, 3 * peak)).toBeCloseTo(-LOOK.cannon.shake, 9); // and it swings both ways
    for (const p of [0.1, 0.5, 1]) {
      for (let i = 0; i < 60; i++) expect(Math.abs(cannonShake(p, i * 0.0137))).toBeLessThanOrEqual(LOOK.cannon.shake * p + 1e-12);
    }
  });
});

describe('what the renderer leaves out while a cannon holds it', () => {
  const vp = { width: 1600, height: 900 };
  const view = { cx: 80, cy: 10, zoom: 1 };
  const scale = viewScale(view, vp);

  function drawScene(parts: Parameters<typeof course>[0], scene: Partial<Scene>) {
    const { calls } = useRecordingCanvas();
    const renderer = new Renderer(document.createElement('canvas'));
    renderer.resize(vp, 1);
    calls.length = 0; // forget the set-up
    renderer.draw({ course: course(parts, { width: 160, height: 180, start: null, goal: null }), ...scene }, view);
    return (name: string) => calls.filter((c) => c.name === name).map((c) => c.args as number[]);
  }
  const marble = (x: number, over: Partial<MarbleDraw> = {}): MarbleDraw => ({ x, y: 8, angle: 0, color: '#e53935', ...over });

  it('[REQ-PRT-07] hidden marbles and hidden parts are not drawn', () => {
    // a marble is a body and a streak: two arcs; a trail adds one arc per point
    const arcs = (marbles: MarbleDraw[]) => drawScene([], { marbles })('arc').length;
    const trail = [{ x: 79, y: 8 }, { x: 79.5, y: 8 }];
    expect(arcs([])).toBe(0);
    expect(arcs([marble(80), marble(81)])).toBe(4);
    expect(arcs([marble(80), marble(81, { hidden: true })])).toBe(2);
    expect(arcs([marble(80, { hidden: true, trail }), marble(81, { hidden: true })])).toBe(0); // its trail goes with it
    expect(arcs([marble(80, { hidden: false, trail })])).toBe(4);

    const parts = [force('cannon', 78, 10, 0, 'c'), free('circle', 82, 10, 0.4, 0.4, 0, [], 'p')];
    const all = drawScene(parts, {});
    expect(all('roundRect')).toHaveLength(1); const circles = all('ellipse').length;
    const noCircle = drawScene(parts, { hidden: new Set(['p']) });
    expect(noCircle('roundRect')).toHaveLength(1); expect(noCircle('ellipse').length).toBeLessThan(circles);
    const noCannon = drawScene(parts, { hidden: new Set(['c']) });
    expect(noCannon('roundRect')).toHaveLength(0); expect(noCannon('ellipse').length).toBe(circles - 1); // the cannon's muzzle goes, the circle stays
    expect(drawScene(parts, { hidden: new Set(['c', 'p']) })('ellipse')).toHaveLength(0);
  });

  it('[REQ-PRT-07] a charging cannon is drawn shifted along its barrel by cannonShake', () => {
    const progress = 0.9; // 0.9 × 0.5 s = 6.3 shakes: well away from a zero crossing
    const u = cannonShake(progress, progress * CANNON_CHARGE_SECONDS);
    expect(Math.abs(u)).toBeGreaterThan(0.02);
    for (const angle of [0, 0.6, -Math.PI / 2]) {
      const part = force('cannon', 80, 10, angle, 'c');
      const at = (scene: Partial<Scene>) => drawScene([part], scene)('translate')[0];
      const still = at({}); const shaken = at({ charging: new Map([['c', progress]]) });
      expect(shaken[0] - still[0]).toBeCloseTo(u * Math.cos(angle) * scale, 6);
      expect(shaken[1] - still[1]).toBeCloseTo(u * Math.sin(angle) * scale, 6);
      expect(at({ charging: new Map([['other', progress]]) })).toEqual(still); // only the cannon that holds something
      expect(at({ charging: new Map([['c', 0]]) })).toEqual(still); // no charge yet: not moving
    }
  });
});

describe('the cannon path band (DES-15)', () => {
  const world = (parts: Parameters<typeof course>[0]) => course(parts, { width: 160, height: 180, start: null, goal: null });
  const startOf = (path: { slow: Vec2[]; fast: Vec2[] }) => path.slow[0];

  it('[REQ-EDT-09] the editor shows one band per cannon and follows a dragged cannon', () => {
    const a = force('cannon', 40, 20, 0, 'a');
    const b = force('cannon', 100, 30, Math.PI, 'b');
    const c = world([a, b, fixed('rect', 70, 50, 4, 0.4)]);

    const both = cannonPathsFor({ course: c, cannonPaths: true });
    expect(both.map(startOf)).toEqual([cannonMuzzlePoint(a), cannonMuzzlePoint(b)]);
    expect(both[0]).toEqual(cannonPath(a, c));

    // off unless asked for: the race never asks
    expect(cannonPathsFor({ course: c })).toEqual([]);
    expect(cannonPathsFor({ course: c, cannonPaths: false })).toEqual([]);
    expect(cannonPathsFor({ course: world([fixed('rect', 70, 50, 4, 0.4)]), cannonPaths: true })).toEqual([]);

    // a cannon being dragged: the original is in removed, the copy on the finger is the preview
    const dragged = { ...a, x: 60, y: 25, angle: -0.5 };
    const moving = cannonPathsFor({ course: c, cannonPaths: true, removed: new Set(['a']), preview: { part: dragged, rejected: false } });
    expect(moving.map(startOf)).toEqual([cannonMuzzlePoint(b), cannonMuzzlePoint(dragged)]);
    expect(moving.map(startOf)).not.toContainEqual(cannonMuzzlePoint(a));
    // removed alone drops the cannon, and a preview that is not a cannon adds nothing
    expect(cannonPathsFor({ course: c, cannonPaths: true, removed: new Set(['a']) }).map(startOf)).toEqual([cannonMuzzlePoint(b)]);
    const plate = { part: fixed('rect', 20, 20, 2, 0.2, 0, 'p'), rejected: false };
    expect(cannonPathsFor({ course: c, cannonPaths: true, removed: new Set(['p']), preview: plate })).toHaveLength(2);
  });

  describe('drawn', () => {
    const vp = { width: 1600, height: 900 };
    const view = { cx: 60, cy: 25, zoom: 1 };
    const scale = viewScale(view, vp);
    const screen = (points: Vec2[]) => points.map((p) => worldToScreen(p, view, vp));

    /**
     * The draw calls in order; fill and stroke carry the context settings they were made with.
     * The recording context keeps no state of its own, so save and restore are done here.
     */
    function drawCalls(parts: Parameters<typeof course>[0], scene: Partial<Scene>): CanvasCall[] {
      const { ctx, calls } = recordingContext();
      const probe = ctx as unknown as Record<string, unknown>;
      const keys = ['globalAlpha', 'lineWidth', 'lineCap', 'lineJoin'];
      Object.assign(probe, { globalAlpha: 1, lineWidth: 1, lineCap: 'butt', lineJoin: 'miter' }); // the canvas defaults
      const saved: Record<string, unknown>[] = [];
      probe.save = () => { calls.push({ name: 'save', args: [] }); saved.push(Object.fromEntries(keys.map((k) => [k, probe[k]]))); };
      probe.restore = () => { calls.push({ name: 'restore', args: [] }); Object.assign(probe, saved.pop()); };
      for (const name of ['fill', 'stroke']) {
        probe[name] = () => void calls.push({ name, args: [{ alpha: ctx.globalAlpha, width: ctx.lineWidth, cap: ctx.lineCap, join: ctx.lineJoin }] });
      }
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never);
      const renderer = new Renderer(document.createElement('canvas'));
      renderer.resize(vp, 1);
      calls.length = 0; // forget the set-up
      renderer.draw({ course: world(parts), marbles: [{ x: 60, y: 25, angle: 0, color: '#e53935' }], ...scene }, view);
      return calls;
    }
    /** The points a run of moveTo / lineTo calls goes through. */
    const trace = (calls: CanvasCall[]): Vec2[] =>
      calls.filter((c) => c.name === 'moveTo' || c.name === 'lineTo').map((c) => ({ x: (c.args as number[])[0], y: (c.args as number[])[1] }));

    it('[REQ-EDT-09] a band is drawn as a filled strip between its edges', () => {
      const cannon = force('cannon', 56, 22, 0, 'c'); // in view
      const without = drawCalls([cannon], {});
      const calls = drawCalls([cannon], { cannonPaths: true });
      const count = (list: CanvasCall[], name: string) => list.filter((c) => c.name === name).length;
      expect(count(calls, 'fill')).toBe(count(without, 'fill') + 1);
      expect(count(calls, 'stroke')).toBe(count(without, 'stroke') + 2);

      // everything else is as before: the band is one block of calls
      const extra = calls.length - without.length;
      const at = calls.findIndex((c, i) => JSON.stringify(c) !== JSON.stringify(without[i]));
      expect(extra).toBeGreaterThan(0);
      expect(calls.slice(at + extra)).toEqual(without.slice(at));
      const band = calls.slice(at, at + extra);

      // a polygon along the slow edge and back along the fast edge, translucent; then each edge as a marble-wide line, round at the ends and corners
      const { slow, fast } = cannonPath(cannon, world([cannon]));
      const filled = band.findIndex((c) => c.name === 'fill');
      const first = band.findIndex((c) => c.name === 'stroke');
      expect(filled).toBeGreaterThan(-1); expect(first).toBeGreaterThan(-1);
      const polygon = trace(band.slice(0, filled));
      const expected = screen([...slow, ...[...fast].reverse()]);
      expect(polygon).toHaveLength(expected.length);
      polygon.forEach((p, i) => { expect(p.x).toBeCloseTo(expected[i].x, 6); expect(p.y).toBeCloseTo(expected[i].y, 6); });
      expect(band[filled].args[0]).toMatchObject({ alpha: CANNON_PATH.alpha });

      const strokes = band.map((c, i) => [c, i] as const).filter(([c]) => c.name === 'stroke');
      expect(strokes).toHaveLength(2);
      let from = filled + 1;
      for (const [[stroke, i], edge] of [[strokes[0], slow], [strokes[1], fast]] as const) {
        expect(stroke.args[0]).toMatchObject({ alpha: CANNON_PATH.alpha, cap: 'round', join: 'round' });
        expect((stroke.args[0] as { width: number }).width).toBeCloseTo(2 * MARBLE_RADIUS * scale, 9);
        const line = trace(band.slice(from, i));
        const want = screen(edge);
        expect(line).toHaveLength(want.length);
        line.forEach((p, k) => { expect(p.x).toBeCloseTo(want[k].x, 6); expect(p.y).toBeCloseTo(want[k].y, 6); });
        from = i + 1;
      }

      // under the parts and the marbles: the band is finished before the cannon's tube and any marble is drawn
      const name = (list: CanvasCall[], n: string) => list.findIndex((c) => c.name === n);
      expect(at + extra).toBeLessThanOrEqual(name(calls, 'roundRect'));
      expect(at + extra).toBeLessThanOrEqual(name(calls, 'arc'));
      expect(at).toBeGreaterThan(calls.map((c) => c.name).lastIndexOf('fillRect')); // after the background
    });
  });
});

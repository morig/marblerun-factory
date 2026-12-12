// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SIZES, LOOK, SELECTION_MIN_HALF_PX } from '../../src/config';
import { handlePositions } from '../../src/render/handles';
import { Renderer } from '../../src/render/renderer';
import { worldToScreen } from '../../src/render/view';
import { course, free } from '../helpers/courses';

type Call = { name: string; args: unknown[] };

/** A 2D context that does nothing but remember the path calls (jsdom has no canvas). */
function recordingContext(): { ctx: CanvasRenderingContext2D; calls: Call[] } {
  const calls: Call[] = [];
  const noop = (): void => undefined;
  const ctx = new Proxy(
    {},
    {
      get(target: Record<string, unknown>, name: string) {
        if (name === 'createPattern') return () => ({ setTransform: noop });
        if (name === 'createLinearGradient') return () => ({ addColorStop: noop });
        if (name in target) return target[name];
        return (...args: unknown[]) => void calls.push({ name, args });
      },
      set(target: Record<string, unknown>, name: string, value: unknown) {
        target[name] = value;
        return true;
      },
    },
  ) as unknown as CanvasRenderingContext2D;
  return { ctx, calls };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the selection drawing', () => {
  // The opening view on the phone: zoom 0.415 on a 558x360 canvas.
  const phone = { width: 558, height: 360 };
  const open = { cx: 80, cy: 10, zoom: 0.415 };

  function drawSelected(w: number, h: number) {
    const { ctx, calls } = recordingContext();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never);
    const part = free('circle', 80, 10, w, h, 0, [], 'p');
    const renderer = new Renderer(document.createElement('canvas'));
    renderer.resize(phone, 1);
    calls.length = 0; // forget the set-up
    renderer.draw({ course: course([part], { width: 160, height: 180, start: { x: 80, y: 3 }, goal: { x: 80, y: 30 } }), selection: { kind: 'part', partId: 'p' } }, open);
    return { calls, part };
  }

  it('[REQ-EDT-03] draws the frame, ↻, 🗑 and the corners where handlePositions says, which is where the hit test looks', () => {
    const { calls, part } = drawSelected(DEFAULT_SIZES.circle.w, DEFAULT_SIZES.circle.h);
    const h = handlePositions(part, open, phone);

    // The dashed frame: nw → ne → se → sw, as one path.
    const path = calls.filter((c) => c.name === 'moveTo' || c.name === 'lineTo').map((c) => `${c.name}:${(c.args as number[]).map((n) => n.toFixed(3)).join(',')}`);
    const f = (name: string, p: { x: number; y: number }) => `${name}:${p.x.toFixed(3)},${p.y.toFixed(3)}`;
    const frame = [f('moveTo', h.nw), f('lineTo', h.ne), f('lineTo', h.se), f('lineTo', h.sw)];
    const start = path.findIndex((_, i) => frame.every((entry, k) => path[i + k] === entry));
    expect(start).toBeGreaterThanOrEqual(0);

    // ↻ and 🗑: the discs are centred on the handle positions.
    const arcs = calls.filter((c) => c.name === 'arc').map((c) => c.args as number[]);
    expect(arcs.some(([x, y, r]) => Math.abs(x - h.rotate.x) < 1e-6 && Math.abs(y - h.rotate.y) < 1e-6 && r === LOOK.selection.rotateRadiusPx)).toBe(true);
    expect(arcs.some(([x, y, r]) => Math.abs(x - h.trash.x) < 1e-6 && Math.abs(y - h.trash.y) < 1e-6 && r === LOOK.selection.trashRadiusPx)).toBe(true);

    // The four corner squares are centred on the corners.
    const rects = calls.filter((c) => c.name === 'rect').map((c) => c.args as number[]);
    for (const corner of [h.nw, h.ne, h.sw, h.se]) {
      const s = LOOK.selection.cornerPx;
      expect(rects.some(([x, y, w, ht]) => w === s && ht === s && Math.abs(x + s / 2 - corner.x) < 1e-6 && Math.abs(y + s / 2 - corner.y) < 1e-6)).toBe(true);
    }
  });

  it('[REQ-EDT-03] the frame drawn round a 10px circle is the 28px minimum, not the 9px of its outline plus padding', () => {
    const { calls } = drawSelected(DEFAULT_SIZES.circle.w, DEFAULT_SIZES.circle.h);
    const c = worldToScreen({ x: 80, y: 10 }, open, phone);
    const moves = calls.filter((x) => x.name === 'moveTo').map((x) => x.args as number[]);
    const nw = moves.find(([x, y]) => Math.abs(x - (c.x - SELECTION_MIN_HALF_PX)) < 1e-6 && Math.abs(y - (c.y - SELECTION_MIN_HALF_PX)) < 1e-6);
    expect(nw).toBeDefined();
  });
});

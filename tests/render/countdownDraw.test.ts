// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { COUNTDOWN } from '../../src/config';
import { Renderer, type Scene } from '../../src/render/renderer';
import { COLORS } from '../../src/render/textures';
import { countdownFrame } from '../../src/race/countdown';
import { useRecordingCanvas, type CanvasCall } from '../helpers/canvas';
import { course, force } from '../helpers/courses';

afterEach(() => {
  vi.restoreAllMocks();
});

const vp = { width: 1600, height: 900 };
const view = { cx: 80, cy: 10, zoom: 1 };
const world = (parts: Parameters<typeof course>[0] = []) => course(parts, { width: 160, height: 180, start: null, goal: null });

function draw(scene: Partial<Scene>, dpr = 1, size = vp): CanvasCall[] {
  const { calls } = useRecordingCanvas({ snapshot: ['fillStyle', 'strokeStyle', 'lineWidth', 'globalAlpha', 'font', 'textAlign', 'textBaseline'] });
  const renderer = new Renderer(document.createElement('canvas'));
  renderer.resize(size, dpr);
  calls.length = 0; // forget the set-up
  renderer.draw({ course: world(), ...scene }, view);
  return calls;
}
const named = (calls: CanvasCall[], name: string): CanvasCall[] => calls.filter((c) => c.name === name);

describe('the countdown digit (DES-15)', () => {
  it('[REQ-RAC-12] the countdown digit is drawn in the middle of the screen', () => {
    const calls = draw({ countdown: { digit: 3, scale: 1, alpha: 1 } });
    const texts = named(calls, 'fillText');
    expect(texts).toHaveLength(1);
    expect(texts[0].args).toEqual(['3', 800, 450]);
    expect(texts[0].props).toMatchObject({ textAlign: 'center', textBaseline: 'middle', fillStyle: COLORS.countdown });
    // the same middle on a high-density screen: the drawing is in CSS px
    expect(named(draw({ countdown: { digit: 2, scale: 1, alpha: 1 } }, 2), 'fillText')[0].args).toEqual(['2', 800, 450]);
  });

  it('[REQ-RAC-12] without a countdown there is no digit', () => {
    expect(named(draw({}), 'fillText')).toHaveLength(0);
    expect(named(draw({ countdown: null }), 'fillText')).toHaveLength(0);
    expect(named(draw({ countdown: undefined }), 'fillText')).toHaveLength(0);
  });

  it('[REQ-RAC-12] the digit is bold white with a dark outline, half the screen height times the scale, as see-through as asked', () => {
    for (const scale of [1, 0.5, 1.25]) {
      const calls = draw({ countdown: { digit: 1, scale, alpha: 0.4 } });
      const [stroke] = named(calls, 'strokeText');
      const [fill] = named(calls, 'fillText');
      const px = vp.height * COUNTDOWN.sizeRatio * scale;
      expect(fill.props?.font).toMatch(new RegExp(`^bold ${px}px `));
      expect(stroke.props?.font).toBe(fill.props?.font);
      expect(stroke.args).toEqual(['1', 800, 450]);
      expect(stroke.props?.strokeStyle).toBe(COLORS.countdownEdge);
      expect(stroke.props?.lineWidth).toBeGreaterThan(0);
      expect(fill.props?.fillStyle).toBe('#ffffff');
      expect(fill.props?.globalAlpha).toBe(0.4);
      expect(stroke.props?.globalAlpha).toBe(0.4);
      expect(calls.indexOf(stroke)).toBeLessThan(calls.indexOf(fill)); // the outline goes under the white
    }
  });

  it('[REQ-RAC-12] the countdown digit is sized by the short side, so it fits a portrait screen', () => {
    const portrait = { width: 390, height: 844 };
    const [fill] = named(draw({ countdown: { digit: 3, scale: 1.25, alpha: 1 } }, 1, portrait), 'fillText');
    const px = Math.min(portrait.width, portrait.height) * COUNTDOWN.sizeRatio * 1.25;
    expect(fill.props?.font).toMatch(new RegExp(`^bold ${px}px `));
    expect(fill.args).toEqual(['3', 195, 422]); // still in the middle
  });

  it('[REQ-RAC-12] the digit follows countdownFrame: bigger as the scale grows, fading as alpha falls', () => {
    const early = countdownFrame(0.15)!;
    const late = countdownFrame(0.9)!;
    const sizeOf = (frame: typeof early) => Number.parseFloat((named(draw({ countdown: frame }), 'fillText')[0].props?.font as string).replace('bold ', ''));
    expect(sizeOf(early)).toBeGreaterThan(sizeOf(late));
    expect(named(draw({ countdown: late }), 'fillText')[0].props?.globalAlpha).toBe(late.alpha);
  });

  it('[REQ-RAC-12] the digit is drawn last, over the parts, the marbles and the handles, and leaves the drawing state as it found it', () => {
    const parts = [force('cannon', 80, 10, 0, 'c')];
    const calls = draw({
      course: world(parts),
      marbles: [{ x: 80, y: 8, angle: 0, color: '#e53935' }],
      selection: { partId: 'c', kind: 'part' },
      countdown: { digit: 3, scale: 1, alpha: 1 },
    });
    const at = calls.indexOf(named(calls, 'strokeText')[0]);
    expect(at).toBeGreaterThan(calls.map((c) => c.name).lastIndexOf('arc'));
    expect(at).toBeGreaterThan(calls.map((c) => c.name).lastIndexOf('stroke'));
    expect(at).toBeGreaterThan(calls.map((c) => c.name).lastIndexOf('fill'));
    expect(calls.slice(at).every((c) => ['strokeText', 'fillText', 'save', 'restore'].includes(c.name))).toBe(true);
    // save and restore are paired around the digit
    const names = calls.map((c) => c.name);
    expect(names.filter((n) => n === 'save').length).toBe(names.filter((n) => n === 'restore').length);
  });

  it('[REQ-RAC-12] the other scene parts still draw with a countdown on', () => {
    const parts = [force('cannon', 80, 10, 0, 'c')];
    const without = draw({ course: world(parts), hidden: new Set(['c']) });
    const withDigit = draw({ course: world(parts), hidden: new Set(['c']), countdown: { digit: 3, scale: 1, alpha: 1 } });
    expect(withDigit.filter((c) => c.name !== 'strokeText' && c.name !== 'fillText').map((c) => c.name))
      .toEqual(without.map((c) => c.name).concat(['save', 'restore']));
  });
});

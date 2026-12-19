// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { COPY } from '../../src/app/copy';
import { setLanguage } from '../../src/app/lang';
import { VIDEO_LAYOUT } from '../../src/config';
import { COLORS } from '../../src/render/textures';
import { drawVideoFrame } from '../../src/render/videoFrame';
import type { RaceResultEntry } from '../../src/sim/raceSim';
import { recordingContext, type CanvasCall } from '../helpers/canvas';

const size = { width: 1560, height: 720 };
/** The race canvas: 780 x 360 on the screen, the same shape as the video. */
const source = { name: 'race canvas', width: 780, height: 360 } as unknown as HTMLCanvasElement;

const entries: RaceResultEntry[] = [
  { marble: 3, color: '#43a047', status: 'finished', rank: 1 },
  { marble: 0, color: '#e53935', status: 'finished', rank: 2 },
  { marble: 5, color: '#fb8c00', status: 'finished', rank: 3 },
  { marble: 2, color: '#fdd835', status: 'unranked', rank: null },
  { marble: 7, color: '#00acc1', status: 'unranked', rank: null },
  { marble: 1, color: '#1e88e5', status: 'out', rank: null },
  { marble: 4, color: '#8e24aa', status: 'out', rank: null },
  { marble: 6, color: '#ec407a', status: 'out', rank: null },
];

function frame(overlay: { finished: string[]; result: RaceResultEntry[] | null }): CanvasCall[] {
  const { ctx, calls } = recordingContext({ snapshot: ['fillStyle', 'globalAlpha', 'textAlign'] });
  drawVideoFrame(ctx, source, size, overlay);
  return calls;
}
const named = (calls: CanvasCall[], name: string): CanvasCall[] => calls.filter((c) => c.name === name);
const texts = (calls: CanvasCall[]): string[] => named(calls, 'fillText').map((c) => c.args[0] as string);
const circles = (calls: CanvasCall[]) => named(calls, 'arc').map((c) => ({ x: c.args[0] as number, y: c.args[1] as number, r: c.args[2] as number }));
/** The fillStyle in force at each fill() — one fill per filled shape, in drawing order. */
const fillColors = (calls: CanvasCall[]): unknown[] => named(calls, 'fill').map((c) => c.props?.fillStyle);

describe('drawVideoFrame (DES-21)', () => {
  it('[REQ-RAC-13] the frame shows the race canvas scaled to the video size', () => {
    const calls = frame({ finished: [], result: null });
    expect(calls[0]).toMatchObject({ name: 'drawImage', args: [source, 0, 0, 1560, 720] });
    expect(named(calls, 'drawImage')).toHaveLength(1);
  });

  it('[REQ-RAC-13] finished marbles appear as colored dots in finish order', () => {
    const finished = ['#43a047', '#e53935', '#fb8c00'];
    const calls = frame({ finished, result: null });
    expect(fillColors(calls)).toEqual(finished);
    const dots = circles(calls);
    expect(dots).toHaveLength(3);
    // along the top, left to right, in the order they finished, all the same size and height
    for (let i = 1; i < dots.length; i++) expect(dots[i].x).toBeGreaterThan(dots[i - 1].x + 2 * dots[i].r);
    for (const dot of dots) {
      expect(dot.y).toBe(dots[0].y);
      expect(dot.r).toBe(dots[0].r);
      expect(dot.y + dot.r).toBeLessThan(size.height * 0.2);
      expect(dot.x - dot.r).toBeGreaterThanOrEqual(0);
      expect(dot.y - dot.r).toBeGreaterThanOrEqual(0);
    }
    expect(dots[0].r).toBeCloseTo(size.height * VIDEO_LAYOUT.dots.radius, 9);
    expect(named(calls, 'stroke')).toHaveLength(3); // each dot has an outline
  });

  it('[REQ-RAC-13] eight finished marbles all fit along the top of the narrowest video', () => {
    const colors = entries.map((e) => e.color);
    const { ctx, calls } = recordingContext();
    drawVideoFrame(ctx, source, { width: 720, height: 720 }, { finished: colors, result: null });
    const dots = named(calls, 'arc').map((c) => ({ x: c.args[0] as number, r: c.args[2] as number }));
    expect(dots).toHaveLength(8);
    for (const dot of dots) expect(dot.x + dot.r).toBeLessThanOrEqual(720);
  });

  it('[REQ-RAC-13] before the result there is no result panel', () => {
    const calls = frame({ finished: ['#43a047'], result: null });
    expect(texts(calls)).toEqual([]);
    expect(named(calls, 'roundRect')).toHaveLength(0);
    expect(named(calls, 'fillRect')).toHaveLength(0); // no dark backdrop
    expect(frame({ finished: [], result: null }).map((c) => c.name)).toEqual(['drawImage']);
  });

  it('[REQ-RAC-13] the result shows けっか and one row per entry in order', () => {
    const calls = frame({ finished: [], result: entries });
    expect(texts(calls)[0]).toBe(COPY.result);
    expect(texts(calls).slice(1)).toEqual(['1', '2', '3']); // only the finished entries have a rank
    // one dot per entry, in the order given
    expect(fillColors(calls).filter((c) => entries.some((e) => e.color === c))).toEqual(entries.map((e) => e.color));
    expect(circles(calls)).toHaveLength(entries.length);
  });

  it('[REQ-LNG-02] the heading in the video follows the language', () => {
    setLanguage('en');
    try {
      expect(texts(frame({ finished: [], result: entries }))[0]).toBe('Results');
    } finally {
      setLanguage('ja');
    }
  });

  it('[REQ-RAC-13] the result comes with a dark backdrop over the whole frame, under the panel', () => {
    const calls = frame({ finished: ['#43a047'], result: entries });
    const backdrop = named(calls, 'fillRect');
    expect(backdrop).toHaveLength(1);
    expect(backdrop[0].args).toEqual([0, 0, 1560, 720]);
    const order = calls.map((c) => c.name);
    expect(order.indexOf('fillRect')).toBeGreaterThan(order.indexOf('drawImage'));
    expect(order.indexOf('fillRect')).toBeLessThan(order.indexOf('fillText'));
  });

  it('[REQ-RAC-13] unranked and out entries are grey and faded; finished ones are plain', () => {
    const calls = frame({ finished: [], result: entries });
    const dotCalls = named(calls, 'fill').filter((c) => entries.some((e) => e.color === c.props?.fillStyle));
    expect(dotCalls.map((c) => c.props?.globalAlpha)).toEqual(
      entries.map((e) => (e.status === 'finished' ? 1 : VIDEO_LAYOUT.fadedAlpha)),
    );
    expect(VIDEO_LAYOUT.fadedAlpha).toBeLessThan(1);
    // the row backgrounds: one colour for finished rows, another for the rest
    const rowColors = named(calls, 'fill')
      .map((c) => c.props?.fillStyle)
      .filter((c) => !entries.some((e) => e.color === c) && c !== undefined);
    const rows = rowColors.slice(1); // the first is the panel itself
    expect(rows).toHaveLength(entries.length);
    const finishedColor = rows[0];
    const otherColor = rows[3];
    expect(otherColor).not.toBe(finishedColor);
    expect(rows.map((c, i) => c === (entries[i].status === 'finished' ? finishedColor : otherColor))).toEqual(entries.map(() => true));
  });

  it('[REQ-RAC-13] the panel is centred and inside the frame, with rows in two columns of four, like the result screen', () => {
    const calls = frame({ finished: [], result: entries });
    const [panel] = named(calls, 'roundRect').map((c) => c.args as number[]);
    const [px, py, pw, ph] = panel;
    expect(px).toBeGreaterThanOrEqual(0);
    expect(py).toBeGreaterThanOrEqual(0);
    expect(px + pw).toBeLessThanOrEqual(size.width);
    expect(py + ph).toBeLessThanOrEqual(size.height);
    expect(px + pw / 2).toBeCloseTo(size.width / 2, 6);
    expect(py + ph / 2).toBeCloseTo(size.height / 2, 6);

    const dots = circles(calls);
    // the first four go down the left column, the next four down the right
    for (let i = 1; i < 4; i++) {
      expect(dots[i].x).toBe(dots[0].x);
      expect(dots[i].y).toBeGreaterThan(dots[i - 1].y);
      expect(dots[i + 4].x).toBe(dots[4].x);
      expect(dots[i + 4].y).toBe(dots[i].y);
    }
    expect(dots[4].x).toBeGreaterThan(dots[0].x);
    for (const dot of dots) {
      expect(dot.x - dot.r).toBeGreaterThanOrEqual(px);
      expect(dot.x + dot.r).toBeLessThanOrEqual(px + pw);
      expect(dot.y - dot.r).toBeGreaterThanOrEqual(py);
      expect(dot.y + dot.r).toBeLessThanOrEqual(py + ph);
    }
  });

  it('[REQ-RAC-13] a short list gets one column, and an empty result still shows the title', () => {
    const few = frame({ finished: [], result: entries.slice(0, 3) });
    const dots = circles(few);
    expect(new Set(dots.map((d) => d.x)).size).toBe(1);
    expect(texts(few)).toEqual([COPY.result, '1', '2', '3']);

    const none = frame({ finished: [], result: [] });
    expect(texts(none)).toEqual([COPY.result]);
    expect(circles(none)).toHaveLength(0);
  });

  it('[REQ-RAC-13] the dots at the top stay under the backdrop once the result is up', () => {
    const calls = frame({ finished: ['#43a047'], result: entries.slice(0, 1) });
    const order = calls.map((c) => c.name);
    expect(order.indexOf('arc')).toBeLessThan(order.indexOf('fillRect')); // the first arc is the top dot
  });

  it('[REQ-RAC-13] on a tall video the finished dots and the result panel stay inside the width', () => {
    // portrait: the race canvas and the video are both tall (iPhone, about 9:19.5)
    const tallSize = { width: 324, height: 720 };
    const tallSource = { name: 'tall race canvas', width: 360, height: 800 } as unknown as HTMLCanvasElement;
    const { ctx, calls } = recordingContext();
    drawVideoFrame(ctx, tallSource, tallSize, { finished: entries.map((e) => e.color), result: entries });
    const dots = named(calls, 'arc').map((c) => ({ x: c.args[0] as number, r: c.args[2] as number }));
    expect(dots).toHaveLength(16); // 8 along the top, 8 in the result rows
    for (const dot of dots) {
      expect(dot.x - dot.r).toBeGreaterThanOrEqual(0);
      expect(dot.x + dot.r).toBeLessThanOrEqual(tallSize.width);
    }
    const [px, py, pw, ph] = named(calls, 'roundRect')[0].args as number[];
    expect(px).toBeGreaterThanOrEqual(0);
    expect(px + pw).toBeLessThanOrEqual(tallSize.width);
    expect(px + pw / 2).toBeCloseTo(tallSize.width / 2, 6);
    expect(py + ph / 2).toBeCloseTo(tallSize.height / 2, 6);
    // the whole thing is smaller than the landscape one, drawn by the width
    expect(dots[0].r).toBeLessThan(tallSize.height * VIDEO_LAYOUT.dots.radius);
  });

  it('[REQ-RAC-13] on a wide video the sizes still follow the height', () => {
    const { ctx, calls } = recordingContext();
    drawVideoFrame(ctx, source, { width: 1600, height: 720 }, { finished: ['#43a047'], result: null });
    expect(named(calls, 'arc')[0].args[2]).toBeCloseTo(720 * VIDEO_LAYOUT.dots.radius, 9);
  });

  it('[REQ-RAC-13] a race canvas of another landscape shape is fitted inside the video with bars, not stretched', () => {
    // Android's browser left full screen mid-race: the canvas is now wider than the video
    const wide = { width: 900, height: 330 } as unknown as HTMLCanvasElement;
    const { ctx, calls } = recordingContext({ snapshot: ['fillStyle'] });
    drawVideoFrame(ctx, wide, size, { finished: [], result: null });
    expect(calls.map((c) => c.name)).toEqual(['fillRect', 'drawImage']);
    expect(calls[0]!.args).toEqual([0, 0, 1560, 720]);
    expect(calls[0]!.props?.fillStyle).toBe(COLORS.videoBars);
    const scale = 1560 / 900; // the width decides: 1560 / 900 < 720 / 330
    const [img, x, y, w, h] = calls[1]!.args as [unknown, number, number, number, number];
    expect(img).toBe(wide);
    expect(x).toBeCloseTo(0);
    expect(w).toBeCloseTo(1560);
    expect(h).toBeCloseTo(330 * scale);
    expect(y).toBeCloseTo((720 - 330 * scale) / 2);
  });

  it('[REQ-RAC-13] a race canvas within 5% of the video shape still fills the whole frame', () => {
    const near = { width: 800, height: 360 } as unknown as HTMLCanvasElement; // 2.6% wider than 1560 x 720
    const { ctx, calls } = recordingContext();
    drawVideoFrame(ctx, near, size, { finished: [], result: null });
    expect(calls.map((c) => c.name)).toEqual(['drawImage']);
    expect(calls[0]!.args.slice(1)).toEqual([0, 0, 1560, 720]);
  });
});


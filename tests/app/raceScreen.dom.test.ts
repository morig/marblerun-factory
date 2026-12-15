// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { COPY } from '../../src/app/copy';
import { createRaceScreen } from '../../src/app/raceScreen';
import type { AppContext, Router, Screen } from '../../src/app/router';
import { saveVideo } from '../../src/app/saveVideo';
import { CANNON_CHARGE_SECONDS, FIXED_DT } from '../../src/config';
import type { Part, Vec2 } from '../../src/model/types';
import { initPhysics } from '../../src/physics/rapier';
import { cannonPathsFor, Renderer, type Scene } from '../../src/render/renderer';
import * as videoFrame from '../../src/render/videoFrame';
import { RaceSim } from '../../src/sim/raceSim';
import { saveRecordVideo } from '../../src/storage/prefs';
import { useRecordingCanvas } from '../helpers/canvas';
import { course, force, free } from '../helpers/courses';
import { stubRecording, unstubRecording } from '../helpers/recording';

// Saving opens the share sheet or a download, which jsdom cannot do: the tests look at what the screen asks for.
vi.mock('../../src/app/saveVideo', () => ({ saveVideo: vi.fn(async () => undefined) }));

beforeAll(initPhysics);

/** The phone's orientation query: `turn()` flips it and tells the listeners, as the browser does. */
function fakeOrientation() {
  const listeners = new Set<(e: { matches: boolean }) => void>();
  const query = {
    matches: false,
    addEventListener: (_: string, l: (e: { matches: boolean }) => void) => void listeners.add(l),
    removeEventListener: (_: string, l: (e: { matches: boolean }) => void) => void listeners.delete(l),
  };
  return {
    query,
    turn(portrait: boolean): void {
      query.matches = portrait;
      for (const l of [...listeners]) l({ matches: portrait });
    },
    get listening(): number {
      return listeners.size;
    },
  };
}

let frames = new Map<number, FrameRequestCallback>();
let nextFrame = 1;
let observed: ResizeObserverCallback | null = null;
let screen: Screen | null = null;

/** Runs the one animation frame that is waiting, at page time `now` (ms). */
function runFrame(now: number): void {
  expect(frames.size).toBe(1);
  const [[id, cb]] = [...frames];
  frames.delete(id);
  cb(now);
}

/** Lets the screen's course load (an awaited repository read) finish. */
const loaded = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

async function mountRace(parts: Part[] = [], goal: { at: Vec2; w?: number } = { at: { x: 80, y: 170 } }) {
  const orientation = fakeOrientation();
  vi.stubGlobal('matchMedia', () => orientation.query);
  const steps = vi.spyOn(RaceSim.prototype, 'step');
  const c = course(parts, {
    width: 160, height: 180, start: { x: 80, y: 3 }, goal: goal.at, ...(goal.w ? { goalSize: { w: goal.w, h: 0.6 } } : {}),
  });
  const ctx = {
    repo: { get: async () => c },
    sound: { unlock: vi.fn(), hit: vi.fn(), chime: vi.fn(), fanfare: vi.fn(), recordingStream: vi.fn(() => null) },
  } as unknown as AppContext;
  const router = { go: vi.fn() } as unknown as Router;
  screen = createRaceScreen(ctx, router, c.id);
  screen.mount(document.body);
  await loaded();
  return { ctx, router, orientation, steps, canvas: document.querySelector('canvas')! };
}

beforeEach(() => {
  frames = new Map();
  nextFrame = 1;
  observed = null;
  useRecordingCanvas();
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    frames.set(nextFrame, cb);
    return nextFrame++;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => void frames.delete(id));
  vi.stubGlobal('ResizeObserver', class {
    constructor(cb: ResizeObserverCallback) {
      observed = cb;
    }
    observe(): void {}
    disconnect(): void {}
  });
  vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue({
    x: 0, y: 0, left: 0, top: 0, width: 800, height: 360, right: 800, bottom: 360, toJSON: () => ({}),
  });
});

afterEach(() => {
  screen?.unmount();
  screen = null;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  unstubRecording();
  vi.mocked(saveVideo).mockClear();
  localStorage.clear();
  delete (document as { visibilityState?: unknown }).visibilityState;
  document.body.replaceChildren();
});

describe('the race screen and the phone\'s orientation', () => {
  it('[REQ-ENV-02] turned to portrait it asks for no more frames, and the physics stops', async () => {
    const { orientation, steps } = await mountRace();
    runFrame(1000); // the first frame carries no time
    runFrame(1000 + 1000 / 60);
    expect(steps.mock.calls.length).toBeGreaterThan(0);

    orientation.turn(true);
    expect(frames.size).toBe(0); // the pending frame is cancelled
    const before = steps.mock.calls.length;

    // A resize while the overlay is up (the viewport changes shape) does not start the loop again either.
    observed!([{ contentRect: { width: 360, height: 800 } } as ResizeObserverEntry], {} as ResizeObserver);
    expect(frames.size).toBe(0);
    expect(steps.mock.calls.length).toBe(before);
  });

  it('[REQ-ENV-02] a frame that was already on its way when the phone turned does not step', async () => {
    const { orientation, steps } = await mountRace();
    runFrame(1000);
    expect(frames.size).toBe(1);
    const [[, pending]] = [...frames];
    orientation.query.matches = true; // the query changes before the change event reaches us
    const before = steps.mock.calls.length;
    frames.clear(); // the browser has dequeued it and is about to call it
    pending(1000 + 1000 / 60);
    expect(steps.mock.calls.length).toBe(before);
    expect(frames.size).toBe(0);
  });

  it('[REQ-ENV-02] turned back to landscape it resumes with a first frame that carries no time, so nothing jumps', async () => {
    const { orientation, steps } = await mountRace();
    runFrame(1000);
    runFrame(1000 + 1000 / 60);
    orientation.turn(true);
    const stopped = steps.mock.calls.length;

    orientation.turn(false);
    expect(frames.size).toBe(1); // one frame is asked for
    // Ten seconds later by the page clock: the first frame must not make up for the time the overlay was up.
    runFrame(11_000);
    expect(steps.mock.calls.length).toBe(stopped);
    // From then on it runs at the normal pace: one 60 Hz frame is two 120 Hz steps.
    runFrame(11_000 + 1000 / 60);
    expect(steps.mock.calls.length - stopped).toBe(Math.round(1 / 60 / FIXED_DT));
  });

  it('[REQ-ENV-02] a screen that opens while the phone is in portrait does not run until it is turned', async () => {
    const orientation = fakeOrientation();
    orientation.query.matches = true;
    vi.stubGlobal('matchMedia', () => orientation.query);
    const steps = vi.spyOn(RaceSim.prototype, 'step');
    const c = course([], { width: 160, height: 180, start: { x: 80, y: 3 }, goal: { x: 80, y: 170 } });
    const ctx = { repo: { get: async () => c }, sound: { unlock: vi.fn() } } as unknown as AppContext;
    screen = createRaceScreen(ctx, { go: vi.fn() } as unknown as Router, c.id);
    screen.mount(document.body);
    await loaded();
    expect(frames.size).toBe(0);
    orientation.turn(false);
    runFrame(5000);
    runFrame(5000 + 1000 / 60);
    expect(steps.mock.calls.length).toBeGreaterThan(0);
  });

  it('[REQ-ENV-02] unmounting stops listening to the orientation, asks for no more frames, and empties the canvas', async () => {
    const { orientation, canvas } = await mountRace();
    expect(orientation.listening).toBe(1);
    expect(canvas.width).toBeGreaterThan(0); // it was drawn into
    screen!.unmount();
    screen = null;
    expect(orientation.listening).toBe(0);
    expect(frames.size).toBe(0);
    expect(canvas.width).toBe(0); // the pixel buffer is let go before the canvas is dropped
    expect(canvas.height).toBe(0);
  });
});

describe('the race screen and a cannon that is charging', () => {
  it('[REQ-PRT-07] a charging cannon is passed shaking, its held marbles are drawn hidden without a trail, and a held part is not drawn', async () => {
    // The cannon sits under the middle of the start: marbles land on its tube and are taken in; a small free circle drops onto it first.
    await mountRace([force('cannon', 80, 5.5, 0, 'c'), free('circle', 79.6, 4.55, 0.4, 0.4, 0, [], 'ball')]);
    const draw = vi.spyOn(Renderer.prototype, 'draw');
    const scenes = (): Scene[] => draw.mock.calls.map(([scene]) => scene);
    let now = 1000;
    const advance = (frames: number): void => { for (let i = 0; i < frames; i++) { runFrame(now); now += 1000 / 60; } };

    advance(4);
    expect(scenes().every((scene) => (scene.charging?.size ?? 0) === 0 && (scene.hidden?.size ?? 0) === 0 && scene.marbles?.every((m) => !m.hidden))).toBe(true);

    advance(Math.ceil(CANNON_CHARGE_SECONDS * 60) + 60); // long enough to land, be taken in, charge and fire
    const charging = scenes().filter((scene) => scene.charging?.has('c'));
    expect(charging.length).toBeGreaterThan(0);
    for (const scene of charging) {
      const progress = scene.charging!.get('c')!;
      expect(progress).toBeGreaterThanOrEqual(0); expect(progress).toBeLessThan(1);
    }
    // while held, a marble is hidden and has no trail; some marble was held at some frame
    const held = charging.flatMap((scene) => scene.marbles!.filter((m) => m.hidden));
    expect(held.length).toBeGreaterThan(0);
    expect(held.every((m) => (m.trail ?? []).length === 0)).toBe(true);
    // the free circle is held by the cannon too: hidden by id
    expect(charging.some((scene) => scene.hidden?.has('ball'))).toBe(true);
    // the charge ends: the circle was fired, and the last scene no longer hides it
    expect(scenes().at(-1)!.hidden?.has('ball')).toBeFalsy();
  });

  it('[REQ-PRT-07] a marble a cannon is still holding when おわり is pressed stays hidden in the picture behind the result', async () => {
    await mountRace([force('cannon', 80, 5.5, 0, 'c'), free('circle', 79.6, 4.55, 0.4, 0.4, 0, [], 'ball')]);
    const draw = vi.spyOn(Renderer.prototype, 'draw');
    const last = (): Scene | undefined => draw.mock.calls.at(-1)?.[0];
    const hiddenMarbles = (scene: Scene | undefined): number[] => (scene?.marbles ?? []).flatMap((m, i) => (m.hidden ? [i] : []));
    let now = 1000;
    for (let i = 0; i < 600 && hiddenMarbles(last()).length === 0; i++) {
      runFrame(now);
      now += 1000 / 60;
    }
    const held = hiddenMarbles(last());
    const heldParts = [...(last()?.hidden ?? [])];
    expect(held.length).toBeGreaterThan(0); // a marble sits in the cannon
    const drawsBefore = draw.mock.calls.length;

    [...document.querySelectorAll('button')].find((b) => b.textContent === COPY.end)!.click();
    expect(draw.mock.calls.length).toBeGreaterThan(drawsBefore); // the last picture, which stays under the result
    const final = last()!;
    expect(hiddenMarbles(final)).toEqual(held); // still hidden (and only those): not shown at the tube's centre
    expect([...(final.hidden ?? [])]).toEqual(heldParts); // like a free part held by the cannon
    expect(document.querySelectorAll('[data-status=unranked]').length).toBeGreaterThanOrEqual(held.length); // they are in the result as unranked
    // a later redraw (the window changes size) keeps them hidden too
    observed!([{ contentRect: { width: 700, height: 315 } } as ResizeObserverEntry], {} as ResizeObserver);
    expect(hiddenMarbles(last())).toEqual(held);
  });

  it('[REQ-EDT-09] the race does not draw the cannon paths', async () => {
    await mountRace([force('cannon', 80, 5.5, 0, 'c')]);
    const draw = vi.spyOn(Renderer.prototype, 'draw');
    for (let i = 0; i < 5; i++) runFrame(1000 + (i * 1000) / 60);
    expect(draw.mock.calls.length).toBeGreaterThan(0);
    expect(draw.mock.calls.every(([scene]) => !scene.cannonPaths && cannonPathsFor(scene).length === 0)).toBe(true);
  });
});

describe('the race screen and the video recording', () => {
  /** What the screen asks of the world for each frame: every pending frame callback runs, at the same page time, as in a browser. */
  function runAll(now: number): void {
    for (const id of [...frames.keys()]) {
      const cb = frames.get(id);
      if (!cb) continue;
      frames.delete(id);
      cb(now);
    }
  }

  /** Frames 250 ms apart (the most the race counts in one frame), which add up exactly in floating point. */
  const STEP = 250;
  const T0 = 1000;
  const at = (frame: number): number => T0 + frame * STEP;
  const COUNTDOWN_FRAMES = 12; // 3 seconds of 250 ms

  /** The goal sits 3u under the start, 9u wide: all eight marbles fall into it and the race is over within a few seconds. */
  const quick = { at: { x: 80, y: 6 }, w: 9 };

  const rows = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('[data-testid=result-row]')];
  const buttonNamed = (name: string): HTMLButtonElement =>
    [...document.querySelectorAll('button')].find((b) => b.textContent === name) as HTMLButtonElement;
  const saveButton = (): HTMLButtonElement | null => document.querySelector('[data-testid=save-video]');
  const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

  /** Runs frames until the result is up. Returns the number of the frame it appeared in. */
  function runUntilResult(first = 0): number {
    let n = first;
    for (; rows().length === 0; n++) {
      runAll(at(n));
      if (n > first + 600) throw new Error('the result never came');
    }
    return n - 1;
  }

  /** Starts a recorded race: the switch on, the browser able to record. */
  async function mountRecorded(parts: Part[] = [], goal?: { at: Vec2; w?: number }, options: { startFails?: boolean } = {}) {
    saveRecordVideo(true);
    const stubs = stubRecording(options);
    const mounted = await mountRace(parts, goal);
    return { ...mounted, ...stubs };
  }

  it('[REQ-RAC-12] with the switch on, the race counts down 3 seconds before the marbles move', async () => {
    const { steps } = await mountRecorded();
    const draw = vi.spyOn(Renderer.prototype, 'draw');
    const shown = () => draw.mock.calls.map(([scene, view]) => ({ scene, view }));

    // 3, 2, 1 at one second each; the first frame carries no time
    const digits: Array<number | null> = [];
    for (let n = 0; n <= COUNTDOWN_FRAMES; n++) {
      runAll(at(n));
      digits.push(shown().at(-1)!.scene.countdown?.digit ?? null);
    }
    expect(digits).toEqual([3, 3, 3, 3, 2, 2, 2, 2, 1, 1, 1, 1, null]);
    expect(steps).not.toHaveBeenCalled(); // the physics did not move at all
    // the marbles and the camera stand still: every picture so far is the same view of the same marbles
    const pictures = shown();
    for (const { scene, view } of pictures) {
      expect(view).toEqual(pictures[0].view);
      expect(scene.marbles!.map((m) => [m.x, m.y])).toEqual(pictures[0].scene.marbles!.map((m) => [m.x, m.y]));
    }

    // the race starts with the next frame, and the three seconds are not paid back to the physics: 20 ms is two 8.3 ms steps
    runAll(at(COUNTDOWN_FRAMES) + 20);
    expect(steps.mock.calls.length).toBe(Math.floor(0.02 / FIXED_DT));
    expect(shown().at(-1)!.scene.countdown ?? null).toBeNull();
  });

  it('[REQ-RAC-12] the countdown waits while the phone is upright, like the race itself', async () => {
    const { steps, orientation } = await mountRecorded();
    const draw = vi.spyOn(Renderer.prototype, 'draw');
    for (let n = 0; n <= 4; n++) runAll(at(n)); // one second in: the 2 is about to show
    orientation.turn(true);
    expect(frames.size).toBe(0);
    orientation.turn(false);
    runAll(at(100)); // a long time later by the page clock: no time is made up for
    expect(draw.mock.calls.at(-1)![0].countdown?.digit).toBe(2);
    for (let n = 1; n < 8; n++) runAll(at(100 + n)); // 1.75 seconds more: still counting down
    expect(draw.mock.calls.at(-1)![0].countdown?.digit).toBe(1);
    expect(steps).not.toHaveBeenCalled();
  });

  it('[REQ-RAC-12] with the switch off, the race starts at once with no recording', async () => {
    const stubs = stubRecording(); // the browser could record, but the switch is off
    const { steps, ctx } = await mountRace();
    const draw = vi.spyOn(Renderer.prototype, 'draw');
    runAll(T0);
    runAll(T0 + 1000 / 60);
    expect(steps.mock.calls.length).toBeGreaterThan(0);
    expect(draw.mock.calls.every(([scene]) => !scene.countdown)).toBe(true);
    expect(stubs.recorders).toHaveLength(0);
    expect(ctx.sound.recordingStream).not.toHaveBeenCalled();
    expect(frames.size).toBe(1); // only the race's own frame loop
  });

  it('[REQ-RAC-12] with the switch on in a browser that cannot record, the race starts at once too', async () => {
    saveRecordVideo(true);
    const { steps } = await mountRace(); // no MediaRecorder in jsdom
    const draw = vi.spyOn(Renderer.prototype, 'draw');
    runAll(T0);
    runAll(T0 + 1000 / 60);
    expect(steps.mock.calls.length).toBeGreaterThan(0);
    expect(draw.mock.calls.every(([scene]) => !scene.countdown)).toBe(true);
    expect(frames.size).toBe(1);
  });

  it('[REQ-RAC-13] recording starts with the countdown and stops 2 seconds after the result appears', async () => {
    const { recorders, ctx } = await mountRecorded([], quick);
    runAll(T0);
    expect(recorders).toHaveLength(1);
    expect(recorders[0].state).toBe('recording'); // it started with the countdown
    expect(recorders[0].options).toEqual({ mimeType: expect.stringContaining('video/mp4'), videoBitsPerSecond: 4_000_000 });
    expect(ctx.sound.recordingStream).toHaveBeenCalledTimes(1);
    expect(frames.size).toBe(2); // the race's frames, and the recorder's own

    for (let n = 1; n <= COUNTDOWN_FRAMES + 2; n++) runAll(at(n));
    expect(recorders[0].state).toBe('recording'); // through the countdown and into the race
    const isOver = vi.spyOn(RaceSim.prototype, 'isOver');
    let over = -1;
    let result = COUNTDOWN_FRAMES + 3;
    for (; rows().length === 0; result++) {
      runAll(at(result));
      if (over < 0 && isOver.mock.results.at(-1)?.value === true) over = result; // the frame in which the last marble was done
      if (result > 600) throw new Error('the result never came');
    }
    result--;
    expect(rows()).toHaveLength(8); // all eight finished
    expect(over).toBeGreaterThan(COUNTDOWN_FRAMES);
    expect(result - over).toBe(5); // and the result came 1.5 seconds (six frames of 0.25) after the last one, as without a recording
    expect(recorders[0].state).toBe('recording');

    // the tail: the recording runs on for 2 seconds of frames after the result (the frame that showed it counts or not, depending on the order)
    for (let n = 1; n <= 6; n++) {
      runAll(at(result + n));
      expect(recorders[0].state).toBe('recording');
    }
    for (let n = 7; n <= 9 && recorders[0].state === 'recording'; n++) runAll(at(result + n));
    expect(recorders[0].state).toBe('inactive');
    expect(recorders[0].calls.stop).toBe(1);
    expect(frames.size).toBe(0); // nothing left running
    expect(recorders[0].calls.pause).toBe(0);
  });

  it('[REQ-RAC-13] おわり shows the result at once and the recording stops 2 seconds later', async () => {
    const { recorders } = await mountRecorded();
    for (let n = 0; n <= COUNTDOWN_FRAMES + 4; n++) runAll(at(n));
    let n = COUNTDOWN_FRAMES + 5;
    buttonNamed(COPY.end).click();
    expect(rows()).toHaveLength(8);
    expect(document.querySelectorAll('[data-status=unranked]')).toHaveLength(8);
    expect(recorders[0].state).toBe('recording');
    for (; n < COUNTDOWN_FRAMES + 5 + 7; n++) {
      runAll(at(n));
      expect(recorders[0].state).toBe('recording');
    }
    runAll(at(n));
    runAll(at(n + 1));
    expect(recorders[0].state).toBe('inactive');
  });

  it('[REQ-RAC-13] おわり during the countdown just finishes the race, with everyone unranked', async () => {
    const { recorders, steps } = await mountRecorded();
    for (let n = 0; n <= 4; n++) runAll(at(n));
    buttonNamed(COPY.end).click();
    expect(steps).not.toHaveBeenCalled();
    expect(rows()).toHaveLength(8);
    expect(document.querySelectorAll('[data-status=unranked]')).toHaveLength(8);
    expect(frames.size).toBe(1); // the race's frame loop is gone; the recorder runs out its 2 seconds
    for (let n = 5; n < 14; n++) runAll(at(n));
    expect(recorders[0].state).toBe('inactive');
  });

  it('[REQ-RAC-13] the video shows the race canvas, the colours in finish order, and the result once it is up', async () => {
    const seen: Array<{ source: unknown; size: { width: number; height: number }; finished: string[]; result: string[] | null }> = [];
    vi.spyOn(videoFrame, 'drawVideoFrame').mockImplementation((_c, source, size, overlay) => {
      seen.push({ source, size, finished: [...overlay.finished], result: overlay.result && overlay.result.map((e) => e.color) });
    });
    const { canvas } = await mountRecorded([], quick);
    runAll(T0);
    runAll(at(1));
    expect(seen.length).toBeGreaterThan(0);
    expect(seen[0].source).toBe(canvas);
    expect(seen[0].size).toEqual({ width: 1600, height: 720 }); // the screen's 800 x 360, at 720 high
    expect(seen[0]).toMatchObject({ finished: [], result: null });

    const result = runUntilResult(2);
    const dots = [...document.querySelectorAll<HTMLElement>('[data-testid=finish-dot]')].map((d) => d.dataset.color);
    const colors = rows().map((r) => r.dataset.color);
    expect(dots).toHaveLength(8);
    expect(colors).toEqual(dots);
    runAll(at(result + 1));
    const last = seen.at(-1)!;
    expect(last.finished).toEqual(dots); // in the order they finished
    expect(last.result).toEqual(colors); // and the result, in the order of the result screen
  });

  it('[REQ-RAC-13] turning the phone upright pauses the recording, and turning back resumes it', async () => {
    const { recorders, orientation } = await mountRecorded();
    for (let n = 0; n <= 3; n++) runAll(at(n));
    expect(recorders[0].state).toBe('recording');
    orientation.turn(true);
    expect(recorders[0].state).toBe('paused');
    expect(frames.size).toBe(0); // neither the race nor the recorder asks for frames
    orientation.turn(false);
    expect(recorders[0].state).toBe('recording');
    expect(recorders[0].calls).toMatchObject({ start: 1, pause: 1, resume: 1 });
    expect(frames.size).toBe(2);
  });

  it('[REQ-RAC-13] the 2 seconds after the result are counted only while the phone lies on its side', async () => {
    const { recorders, orientation } = await mountRecorded();
    for (let n = 0; n <= 2; n++) runAll(at(n));
    buttonNamed(COPY.end).click();
    runAll(at(3));
    runAll(at(4)); // half a second of the tail
    orientation.turn(true);
    expect(recorders[0].state).toBe('paused');
    orientation.turn(false);
    // an hour later by the page clock: no time is made up for
    const later = at(4) + 3_600_000;
    runAll(later);
    expect(recorders[0].state).toBe('recording');
    for (let n = 1; n <= 5; n++) runAll(later + n * STEP); // 1.25 s more: 1.75 s in all
    expect(recorders[0].state).toBe('recording');
    for (let n = 6; n <= 8 && recorders[0].state === 'recording'; n++) runAll(later + n * STEP);
    expect(recorders[0].state).toBe('inactive');
  });

  it('[REQ-RAC-13] turning back to landscape does not copy the race canvas into the video while it is still portrait-shaped', async () => {
    const copied: Array<{ width: number; height: number }> = [];
    vi.spyOn(videoFrame, 'drawVideoFrame').mockImplementation((_c, source) => {
      const { width, height } = source as HTMLCanvasElement;
      copied.push({ width, height });
    });
    const { recorders, orientation, canvas } = await mountRecorded();
    for (let n = 0; n <= 3; n++) runAll(at(n));
    expect(copied.length).toBeGreaterThan(0);
    expect(copied.every((c) => c.width === 800 && c.height === 360)).toBe(true); // landscape pictures only so far

    orientation.turn(true);
    observed!([{ contentRect: { width: 360, height: 800 } } as ResizeObserverEntry], {} as ResizeObserver); // resized under the overlay
    expect(canvas).toMatchObject({ width: 360, height: 800 });
    const before = copied.length;
    orientation.turn(false); // the recording resumes before the ResizeObserver has put the canvas right
    expect(recorders[0].state).toBe('recording');
    for (let n = 10; n <= 12; n++) runAll(at(n));
    expect(copied).toHaveLength(before); // the portrait-shaped canvas is not copied
    expect(frames.size).toBe(2); // and the recorder keeps asking for frames: it only skips them

    observed!([{ contentRect: { width: 800, height: 360 } } as ResizeObserverEntry], {} as ResizeObserver); // landscape again
    runAll(at(13));
    expect(copied.length).toBeGreaterThan(before);
    expect(copied.every((c) => c.width === 800 && c.height === 360)).toBe(true); // not one portrait picture in the video
  });

  it('[REQ-RAC-13] a frame that comes while the phone is already upright (before the change reaches us) is not copied either', async () => {
    const copied: unknown[] = [];
    vi.spyOn(videoFrame, 'drawVideoFrame').mockImplementation((_c, source) => void copied.push(source));
    const { orientation } = await mountRecorded();
    for (let n = 0; n <= 2; n++) runAll(at(n));
    const before = copied.length;
    expect(before).toBeGreaterThan(0);
    orientation.query.matches = true; // the query changes before the change event arrives
    runAll(at(3));
    expect(copied).toHaveLength(before);
  });

  it('[REQ-RAC-13] the video keeps taking pictures when the screen becomes another landscape shape, and skips only portrait-shaped ones', async () => {
    const copied: unknown[] = [];
    vi.spyOn(videoFrame, 'drawVideoFrame').mockImplementation((_c, source) => void copied.push(source));
    await mountRecorded(); // the video is 1600 x 720 (800 x 360 on the screen)
    runAll(T0);
    const resize = (width: number, height: number): void =>
      observed!([{ contentRect: { width, height } } as ResizeObserverEntry], {} as ResizeObserver);
    let n = 1;
    const copiedAfterFrame = (): number => {
      runAll(at(n++));
      return copied.length;
    };

    resize(810, 360); // 1% wider: the same shape for the video
    const same = copied.length;
    expect(copiedAfterFrame()).toBeGreaterThan(same);
    // Android's browser leaving full screen (a back gesture mid-race): still landscape, another shape. drawVideoFrame
    // fits it inside the video, so the video does not freeze on the last picture
    resize(800, 560);
    const other = copied.length;
    expect(copiedAfterFrame()).toBeGreaterThan(other);
    resize(360, 800); // a portrait-shaped canvas (a resize on the way to portrait): skipped
    const upright = copied.length;
    expect(copiedAfterFrame()).toBe(upright);
    expect(copiedAfterFrame()).toBe(upright);
    resize(800, 360); // landscape again
    expect(copiedAfterFrame()).toBeGreaterThan(upright);
  });

  it('[REQ-RAC-13] a page that is hidden pauses the recording, and showing it resumes it', async () => {
    const { recorders, orientation } = await mountRecorded();
    for (let n = 0; n <= 2; n++) runAll(at(n));
    const visibility = (state: 'hidden' | 'visible'): void => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
      document.dispatchEvent(new Event('visibilitychange'));
    };
    visibility('hidden');
    expect(recorders[0].state).toBe('paused');
    visibility('visible');
    expect(recorders[0].state).toBe('recording');
    // hidden while the phone is also upright: it stays paused until both are over
    orientation.turn(true);
    visibility('hidden');
    visibility('visible');
    expect(recorders[0].state).toBe('paused');
    orientation.turn(false);
    expect(recorders[0].state).toBe('recording');
  });

  it('[REQ-RAC-14] the save button waits for the video, then saves it as a file named for its type', async () => {
    const { recorders } = await mountRecorded([], quick);
    runAll(T0);
    const result = runUntilResult(1);
    expect(saveButton()!.textContent).toBe(COPY.preparingVideo);
    expect(saveButton()!.disabled).toBe(true); // still recording
    for (let n = 1; n <= 9 && recorders[0].state === 'recording'; n++) runAll(at(result + n));
    await flush();
    expect(saveButton()!.disabled).toBe(false);
    expect(saveButton()!.textContent).toBe(COPY.saveVideo);

    saveButton()!.click();
    expect(saveVideo).toHaveBeenCalledTimes(1); // inside the press itself, with the video in hand
    const [blob, name] = vi.mocked(saveVideo).mock.calls[0];
    expect(blob).toBeInstanceOf(Blob);
    expect(blob.size).toBeGreaterThan(0);
    expect(name).toMatch(/^marblerun-\d{8}-\d{6}\.mp4$/);
    saveButton()!.click(); // a double tap while the first save is still open does not start a second
    expect(saveVideo).toHaveBeenCalledTimes(1);
    await flush();
    saveButton()!.click();
    expect(saveVideo).toHaveBeenCalledTimes(2); // and again, as often as it is wanted
  });

  it('[REQ-RAC-14] a recording that failed has no save button', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { recorders } = await mountRecorded([], undefined, { startFails: true });
    runAll(T0);
    expect(recorders).toHaveLength(1);
    expect(warn).toHaveBeenCalled(); // the recorder says why
    for (let n = 1; n <= COUNTDOWN_FRAMES + 1; n++) runAll(at(n)); // the race goes on without it
    buttonNamed(COPY.end).click();
    await flush();
    expect(rows()).toHaveLength(8);
    expect(saveButton()).toBeNull();
  });

  it('[REQ-RAC-14] again throws the recording away, and starts a new one with its own countdown', async () => {
    const { recorders, ctx } = await mountRecorded([], quick);
    runAll(T0);
    const result = runUntilResult(1);
    expect(recorders[0].state).toBe('recording'); // the tail has not run out yet
    runAll(at(result + 1));

    buttonNamed(COPY.again).click();
    expect(recorders[0].state).toBe('inactive'); // thrown away, not saved
    expect(rows()).toHaveLength(0);
    expect(document.querySelector('[data-testid=save-video]')).toBeNull();
    expect(ctx.sound.unlock).toHaveBeenCalled();
    expect(document.querySelectorAll('[data-testid=finish-dot]')).toHaveLength(0);

    const draw = vi.spyOn(Renderer.prototype, 'draw');
    const next = result + 2;
    runAll(at(next));
    expect(recorders).toHaveLength(2);
    expect(recorders[1].state).toBe('recording');
    expect(draw.mock.calls.at(-1)![0].countdown?.digit).toBe(3); // counting down again
    expect(frames.size).toBe(2); // the old recorder asks for nothing

    // the new race runs to its own result, and its video can be saved
    const second = runUntilResult(next + 1);
    for (let n = 1; n <= 9 && recorders[1].state === 'recording'; n++) runAll(at(second + n));
    await flush();
    expect(recorders[0].calls.stop).toBe(1);
    expect(saveButton()!.disabled).toBe(false);
    saveButton()!.click();
    expect(saveVideo).toHaveBeenCalledTimes(1);
  });

  it('[REQ-RAC-14] again after the video was finished also starts a new recording, and the video colours start over', async () => {
    const seen: string[][] = [];
    vi.spyOn(videoFrame, 'drawVideoFrame').mockImplementation((_c, _source, _size, overlay) => void seen.push([...overlay.finished]));
    const { recorders } = await mountRecorded([], quick);
    runAll(T0);
    const result = runUntilResult(1);
    for (let n = 1; n <= 9 && recorders[0].state === 'recording'; n++) runAll(at(result + n));
    await flush();
    expect(recorders[0].state).toBe('inactive'); // finished by itself
    expect(seen.at(-1)).toHaveLength(8);

    buttonNamed(COPY.again).click();
    const next = result + 12;
    runAll(at(next));
    runAll(at(next + 1));
    expect(recorders).toHaveLength(2);
    expect(recorders[1].state).toBe('recording');
    expect(seen.at(-1)).toEqual([]); // the first frames of the new video have no finished marbles
  });

  it('[REQ-RAC-14] なおす throws the recording away', async () => {
    const { recorders, router } = await mountRecorded();
    for (let n = 0; n <= 3; n++) runAll(at(n));
    buttonNamed(COPY.end).click();
    runAll(at(4));
    expect(recorders[0].state).toBe('recording');
    buttonNamed(COPY.edit).click();
    expect(recorders[0].state).toBe('inactive');
    expect(router.go).toHaveBeenCalledWith(expect.objectContaining({ name: 'editor' }));
    expect(frames.size).toBe(0);
  });

  it('[REQ-RAC-14] leaving the screen throws the recording away, mid-countdown and mid-race', async () => {
    const { recorders } = await mountRecorded();
    for (let n = 0; n <= 3; n++) runAll(at(n));
    screen!.unmount();
    screen = null;
    expect(recorders[0].state).toBe('inactive');
    expect(frames.size).toBe(0);

    const second = await mountRecorded();
    for (let n = 0; n <= COUNTDOWN_FRAMES + 3; n++) runAll(at(n));
    expect(second.recorders[0].state).toBe('recording');
    screen!.unmount();
    screen = null;
    expect(second.recorders[0].state).toBe('inactive');
    expect(frames.size).toBe(0);
  });
});

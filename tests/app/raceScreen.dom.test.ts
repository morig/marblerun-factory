// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRaceScreen } from '../../src/app/raceScreen';
import type { AppContext, Router, Screen } from '../../src/app/router';
import { CANNON_CHARGE_SECONDS, FIXED_DT } from '../../src/config';
import type { Part } from '../../src/model/types';
import { initPhysics } from '../../src/physics/rapier';
import { cannonPathsFor, Renderer, type Scene } from '../../src/render/renderer';
import { RaceSim } from '../../src/sim/raceSim';
import { useRecordingCanvas } from '../helpers/canvas';
import { course, force, free } from '../helpers/courses';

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

async function mountRace(parts: Part[] = []) {
  const orientation = fakeOrientation();
  vi.stubGlobal('matchMedia', () => orientation.query);
  const steps = vi.spyOn(RaceSim.prototype, 'step');
  const c = course(parts, { width: 160, height: 180, start: { x: 80, y: 3 }, goal: { x: 80, y: 170 } });
  const ctx = {
    repo: { get: async () => c },
    sound: { unlock: vi.fn(), hit: vi.fn(), chime: vi.fn(), fanfare: vi.fn() },
  } as unknown as AppContext;
  const router = { go: vi.fn() } as unknown as Router;
  screen = createRaceScreen(ctx, router, c.id);
  screen.mount(document.body);
  await loaded();
  return { orientation, steps, canvas: document.querySelector('canvas')! };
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

  it('[REQ-EDT-09] the race does not draw the cannon paths', async () => {
    await mountRace([force('cannon', 80, 5.5, 0, 'c')]);
    const draw = vi.spyOn(Renderer.prototype, 'draw');
    for (let i = 0; i < 5; i++) runFrame(1000 + (i * 1000) / 60);
    expect(draw.mock.calls.length).toBeGreaterThan(0);
    expect(draw.mock.calls.every(([scene]) => !scene.cannonPaths && cannonPathsFor(scene).length === 0)).toBe(true);
  });
});

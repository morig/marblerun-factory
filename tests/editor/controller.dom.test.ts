// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { EditorController, markTile, type TrayItem } from '../../src/editor/controller';
import { EditorStore } from '../../src/editor/store';
import { DEFAULT_SIZES } from '../../src/config';
import type { ForcePart, ShapePart, Vec2 } from '../../src/model/types';
import { cannonMuzzlePoint } from '../../src/physics/forces';
import { initPhysics } from '../../src/physics/rapier';
import { cannonPathsFor, type Renderer, type Scene } from '../../src/render/renderer';
import { course, force, free } from '../helpers/courses';

beforeAll(initPhysics);

// The canvas fills x 0..800, y 0..360 of the page; the tray sits to its right.
const CANVAS = { left: 0, top: 0, width: 800, height: 360 };
const OVER_TRAY: Vec2 = { x: 850, y: 100 };
const FREE_RECT: TrayItem = { kind: 'shape', shape: 'rect', mobility: 'free' };

let frames: FrameRequestCallback[] = [];

/** Runs the animation frames requested so far (the controller draws on demand, one frame per change). */
function flushFrames(): void {
  const pending = frames;
  frames = [];
  for (const cb of pending) cb(performance.now());
}

function pointer(type: string, id: number, at: Vec2): PointerEvent {
  return new PointerEvent(type, {
    pointerId: id, pointerType: 'touch', isPrimary: true, button: 0,
    clientX: at.x, clientY: at.y, bubbles: true, cancelable: true,
  });
}

function rect(r: { left: number; top: number; width: number; height: number }): DOMRect {
  return { ...r, x: r.left, y: r.top, right: r.left + r.width, bottom: r.top + r.height, toJSON: () => r } as DOMRect;
}

/** A tray tile like the screen's: a button with a child element, which is what a finger actually lands on. */
function tile(item: TrayItem): { button: HTMLButtonElement; child: HTMLSpanElement } {
  const button = document.createElement('button');
  const child = document.createElement('span');
  button.append(child);
  markTile(button, item);
  return { button, child };
}

function setup() {
  const canvas = document.createElement('canvas');
  canvas.getBoundingClientRect = () => rect(CANVAS);
  const tray = document.createElement('div');
  document.body.append(canvas, tray);
  const scenes: Scene[] = [];
  const renderer = { resize: () => undefined, draw: (scene: Scene) => void scenes.push(scene) } as unknown as Renderer;
  const store = new EditorStore(course([], { width: 160, height: 180, start: { x: 80, y: 3 }, goal: { x: 80, y: 21 } }), {
    onSave: () => undefined,
  });
  const controller = new EditorController(canvas, tray, store, renderer);
  const lastScene = (): Scene => {
    flushFrames();
    return scenes[scenes.length - 1];
  };
  /** A page point over the canvas for a world point. */
  const at = (x: number, y: number): Vec2 => controller.worldToScreen({ x, y });
  const shapes = () => store.course.parts.filter((p) => p.kind === 'shape');
  return { canvas, tray, store, controller, lastScene, at, shapes };
}

let dispose: (() => void) | null = null;

beforeEach(() => {
  frames = [];
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb));
  vi.stubGlobal('cancelAnimationFrame', () => undefined);
  vi.stubGlobal('ResizeObserver', class {
    observe(): void {}
    disconnect(): void {}
  });
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }),
  });
});

afterEach(() => {
  dispose?.();
  dispose = null;
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('a tile drag whose pointer capture is lost', () => {
  it('[REQ-EDT-02] is cancelled when its tile leaves the document, and the editor keeps working', () => {
    const { canvas, tray, store, controller, lastScene, at, shapes } = setup();
    dispose = () => controller.dispose();
    const first = tile(FREE_RECT);
    tray.append(first.button);

    // One finger drags the tile over the canvas: the part follows it.
    first.child.dispatchEvent(pointer('pointerdown', 7, OVER_TRAY));
    first.button.dispatchEvent(pointer('pointermove', 7, at(80, 8)));
    expect(lastScene().preview?.part).toMatchObject({ kind: 'shape', shape: 'rect' });

    // The tile is taken out of the document (as a tab switch would). The browser releases the capture and fires
    // lostpointercapture at the document; the finger then lifts over the canvas, which never had the pointer.
    tray.replaceChildren();
    document.dispatchEvent(pointer('lostpointercapture', 7, at(80, 8)));
    canvas.dispatchEvent(pointer('pointerup', 7, at(80, 8)));
    expect(lastScene().preview ?? null).toBeNull();
    expect(shapes()).toHaveLength(0);

    // A new tile drag works...
    const second = tile(FREE_RECT);
    tray.append(second.button);
    second.child.dispatchEvent(pointer('pointerdown', 8, OVER_TRAY));
    second.button.dispatchEvent(pointer('pointermove', 8, at(80, 8)));
    second.button.dispatchEvent(pointer('pointerup', 8, at(80, 8)));
    expect(shapes()).toHaveLength(1);
    expect(lastScene().preview ?? null).toBeNull();

    // ...and so does a tap on the canvas.
    const placed = shapes()[0];
    const on = at(placed.x, placed.y);
    canvas.dispatchEvent(pointer('pointerdown', 9, on));
    canvas.dispatchEvent(pointer('pointerup', 9, on));
    expect(store.selection).toEqual({ kind: 'part', partId: placed.id });
  });

  it('[REQ-EDT-02] still places its part when the release reaches only the canvas', () => {
    const { canvas, tray, controller, lastScene, at, shapes } = setup();
    dispose = () => controller.dispose();
    const t = tile(FREE_RECT);
    tray.append(t.button);
    t.child.dispatchEvent(pointer('pointerdown', 7, OVER_TRAY));
    t.button.dispatchEvent(pointer('pointermove', 7, at(80, 8)));
    // No capture: the up goes to the element under the finger, the canvas, and never passes the tray.
    canvas.dispatchEvent(pointer('pointerup', 7, at(80, 8)));
    expect(shapes()).toHaveLength(1);
    expect(lastScene().preview ?? null).toBeNull();
  });

  it('[REQ-EDT-02] a lostpointercapture fired at a child of the tile does not cancel the drag', () => {
    const { tray, controller, lastScene, at, shapes } = setup();
    dispose = () => controller.dispose();
    const t = tile(FREE_RECT);
    tray.append(t.button);
    t.child.dispatchEvent(pointer('pointerdown', 7, OVER_TRAY));
    // On touch the browser first captures the touched child, and loses that capture when the controller captures
    // the tile button instead. The event bubbles up through the tray.
    t.child.dispatchEvent(pointer('lostpointercapture', 7, OVER_TRAY));
    t.button.dispatchEvent(pointer('pointermove', 7, at(80, 8)));
    expect(lastScene().preview?.part).toMatchObject({ kind: 'shape', shape: 'rect' });
    t.button.dispatchEvent(pointer('pointerup', 7, at(80, 8)));
    expect(shapes()).toHaveLength(1);
  });

  it('[REQ-EDT-02] a lostpointercapture fired at the tile itself cancels the drag', () => {
    const { tray, controller, lastScene, at, shapes } = setup();
    dispose = () => controller.dispose();
    const t = tile(FREE_RECT);
    tray.append(t.button);
    t.child.dispatchEvent(pointer('pointerdown', 7, OVER_TRAY));
    t.button.dispatchEvent(pointer('pointermove', 7, at(80, 8)));
    t.button.dispatchEvent(pointer('lostpointercapture', 7, at(80, 8)));
    expect(lastScene().preview ?? null).toBeNull();
    t.button.dispatchEvent(pointer('pointerup', 7, at(80, 8)));
    expect(shapes()).toHaveLength(0);
  });

  it('[REQ-EDT-02] dispose stops listening for the drag\'s pointer', () => {
    const { canvas, tray, controller, at, shapes } = setup();
    const t = tile(FREE_RECT);
    tray.append(t.button);
    t.child.dispatchEvent(pointer('pointerdown', 7, OVER_TRAY));
    t.button.dispatchEvent(pointer('pointermove', 7, at(80, 8)));
    controller.dispose();
    canvas.dispatchEvent(pointer('pointerup', 7, at(80, 8)));
    expect(shapes()).toHaveLength(0);
  });
});

describe('the cannon path band in the editor', () => {
  it('[REQ-EDT-09] the editor asks for the bands, and a cannon on the finger or being moved shows its band from where it is now', () => {
    const { canvas, tray, store, controller, lastScene, at } = setup();
    dispose = () => controller.dispose();
    expect(lastScene().cannonPaths).toBe(true);
    expect(cannonPathsFor(lastScene())).toHaveLength(0); // no cannon yet

    // a cannon pulled out of the tray: one band, from the muzzle of the copy on the finger
    const cannonTile = tile({ kind: 'cannon' });
    tray.append(cannonTile.button);
    cannonTile.child.dispatchEvent(pointer('pointerdown', 7, OVER_TRAY));
    cannonTile.button.dispatchEvent(pointer('pointermove', 7, at(60, 10)));
    const pulled = lastScene();
    expect(pulled.preview?.part.kind).toBe('cannon');
    expect(cannonPathsFor(pulled).map((p) => p.slow[0])).toEqual([cannonMuzzlePoint(pulled.preview!.part as ForcePart)]);
    cannonTile.button.dispatchEvent(pointer('pointerup', 7, at(60, 10)));
    const placed = store.course.parts.find((p) => p.kind === 'cannon') as ForcePart;
    expect(cannonPathsFor(lastScene()).map((p) => p.slow[0])).toEqual([cannonMuzzlePoint(placed)]);

    // the placed cannon dragged: its original is hidden and not drawn again; the band follows the copy
    canvas.dispatchEvent(pointer('pointerdown', 8, at(placed.x, placed.y)));
    canvas.dispatchEvent(pointer('pointermove', 8, at(placed.x + 6, placed.y + 3)));
    const moving = lastScene();
    expect(moving.removed?.has(placed.id)).toBe(true);
    expect(moving.preview?.part.id).toBe(placed.id);
    expect(moving.preview?.part.x).toBeGreaterThan(placed.x);
    expect(cannonPathsFor(moving).map((p) => p.slow[0])).toEqual([cannonMuzzlePoint(moving.preview!.part as ForcePart)]);
    expect(cannonPathsFor(moving)).toHaveLength(1);
    canvas.dispatchEvent(pointer('pointerup', 8, at(placed.x + 6, placed.y + 3)));
  });
});

describe('nails: select the part first, then the nail', () => {
  /** A canvas with one free plank (the default size unless told otherwise), nailed at its centre, at (80, 10). */
  function nailedPlank(width: number = DEFAULT_SIZES.rect.w) {
    const env = setup();
    dispose = () => env.controller.dispose();
    const plank = free('rect', 80, 10, width, DEFAULT_SIZES.rect.h, 0, [], 'plank');
    expect(env.store.apply({ type: 'add', part: plank }).ok).toBe(true);
    expect(env.store.apply({ type: 'addNail', point: { x: 80, y: 10 } }).ok).toBe(true);
    let id = 100;
    const tap = (p: Vec2): void => {
      const pointerId = id++;
      env.canvas.dispatchEvent(pointer('pointerdown', pointerId, p));
      env.canvas.dispatchEvent(pointer('pointerup', pointerId, p));
    };
    const drag = (from: Vec2, to: Vec2): void => {
      const pointerId = id++;
      env.canvas.dispatchEvent(pointer('pointerdown', pointerId, from));
      env.canvas.dispatchEvent(pointer('pointermove', pointerId, to));
      env.canvas.dispatchEvent(pointer('pointerup', pointerId, to));
    };
    const part = () => env.store.course.parts.find((p) => p.id === 'plank')!;
    return { ...env, tap, drag, part, nailAt: env.at(80, 10) };
  }

  it('[AG-01][REQ-EDT-03] tap the plank, then tap its nail: the nail is selected', () => {
    const { store, tap, nailAt } = nailedPlank();
    tap(nailAt); // the nail is under the finger, but the plank is not selected yet: this selects the plank
    expect(store.selection).toEqual({ kind: 'part', partId: 'plank' });
    tap(nailAt); // now the same touch picks the nail
    expect(store.selection).toEqual({ kind: 'nail', partId: 'plank', index: 0 });
  });

  it('[AG-01][REQ-EDT-03] a drag that starts on the nail of an unselected plank moves the plank, and the nail goes with it', () => {
    const { store, drag, part, at, nailAt } = nailedPlank();
    drag(nailAt, at(81.5, 10));
    expect(part()).toMatchObject({ x: expect.closeTo(81.5, 1), y: expect.closeTo(10, 1) });
    expect((part() as ShapePart).nails).toEqual([{ x: 0, y: 0 }]); // still at the plank's centre
    expect(store.course.parts.filter((p) => p.kind === 'shape')).toHaveLength(1); // the nail was not pulled out
  });

  it('[AG-01][REQ-EDT-03] with only the plank selected, a drag from the nail still moves the plank (the nail does not come out)', () => {
    const { store, tap, drag, part, at, nailAt } = nailedPlank();
    tap(nailAt);
    expect(store.selection).toEqual({ kind: 'part', partId: 'plank' });
    drag(nailAt, at(81.5, 10));
    expect(part()).toMatchObject({ x: expect.closeTo(81.5, 1) });
    expect((part() as ShapePart).nails).toEqual([{ x: 0, y: 0 }]);
    expect(store.selection).toEqual({ kind: 'part', partId: 'plank' });
  });

  it('[AG-01][REQ-EDT-03] with the nail selected, a drag moves the nail on the plank', () => {
    const { store, tap, drag, part, at, nailAt } = nailedPlank();
    tap(nailAt);
    tap(nailAt);
    expect(store.selection).toEqual({ kind: 'nail', partId: 'plank', index: 0 });
    drag(nailAt, at(80.5, 10));
    const nails = (part() as ShapePart).nails;
    expect(nails).toHaveLength(1);
    expect(nails[0].x).toBeCloseTo(0.5, 1);
    expect(part()).toMatchObject({ x: 80, y: 10 }); // the plank itself did not move
  });

  it('[AG-01][REQ-EDT-03] with the nail selected, dragging it off the plank pulls it out', () => {
    const { store, tap, drag, part, at, nailAt } = nailedPlank();
    tap(nailAt);
    tap(nailAt);
    drag(nailAt, at(80, 14));
    expect((part() as ShapePart).nails).toEqual([]);
    expect(store.selection).toBeNull(); // the selected nail is gone
  });

  it('[AG-01][REQ-EDT-03] with the nail selected, a tap on empty space clears the selection', () => {
    const { store, tap, at, nailAt } = nailedPlank();
    tap(nailAt);
    tap(nailAt);
    expect(store.selection).toEqual({ kind: 'nail', partId: 'plank', index: 0 });
    tap(at(80, 17)); // nothing there
    expect(store.selection).toBeNull();
  });

  it('[AG-01][REQ-EDT-03] with the nail selected, a tap on the plank beyond the nail\'s reach selects the plank again', () => {
    const { store, tap, at, nailAt } = nailedPlank(9); // long enough that its end is far from the nail on screen
    tap(nailAt);
    tap(nailAt);
    expect(store.selection).toEqual({ kind: 'nail', partId: 'plank', index: 0 });
    const end = at(84, 10);
    expect(Math.hypot(end.x - nailAt.x, end.y - nailAt.y)).toBeGreaterThan(28); // beyond HANDLE_HIT_PX
    tap(end);
    expect(store.selection).toEqual({ kind: 'part', partId: 'plank' });
  });
});

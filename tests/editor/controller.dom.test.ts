// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { EditorController, markTile, type TrayItem } from '../../src/editor/controller';
import { EditorStore } from '../../src/editor/store';
import type { Vec2 } from '../../src/model/types';
import { initPhysics } from '../../src/physics/rapier';
import type { Renderer, Scene } from '../../src/render/renderer';
import { course } from '../helpers/courses';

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

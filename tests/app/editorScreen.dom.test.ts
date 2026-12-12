// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEditorScreen } from '../../src/app/editorScreen';
import type { AppContext, Router, Screen } from '../../src/app/router';
import { initPhysics } from '../../src/physics/rapier';
import { useRecordingCanvas } from '../helpers/canvas';
import { course } from '../helpers/courses';

beforeAll(initPhysics);

let screen: Screen | null = null;

beforeEach(() => {
  useRecordingCanvas();
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => undefined);
  vi.stubGlobal('ResizeObserver', class {
    observe(): void {}
    disconnect(): void {}
  });
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }));
  vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue({
    x: 0, y: 0, left: 0, top: 0, width: 558, height: 360, right: 558, bottom: 360, toJSON: () => ({}),
  });
});

afterEach(() => {
  screen?.unmount();
  screen = null;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('the editor screen', () => {
  it('[REQ-EDT-01] unmounting empties the canvas buffer before the canvas is dropped, and the screen goes', async () => {
    const c = course([], { width: 160, height: 180, start: { x: 80, y: 3 }, goal: { x: 80, y: 21 } });
    const ctx = {
      repo: { get: async () => c },
      autosaver: { schedule: vi.fn(), flush: vi.fn(async () => undefined) },
      sound: { unlock: vi.fn() },
    } as unknown as AppContext;
    screen = createEditorScreen(ctx, { go: vi.fn() } as unknown as Router, c.id);
    screen.mount(document.body);
    await new Promise((resolve) => setTimeout(resolve, 0)); // the course loads
    const canvas = document.querySelector<HTMLCanvasElement>('canvas.editor-canvas')!;
    expect(canvas.width).toBeGreaterThan(0); // the renderer sized it

    screen.unmount();
    screen = null;
    expect(canvas.width).toBe(0);
    expect(canvas.height).toBe(0);
    expect(document.querySelector('.editor-screen')).toBeNull();
  });
});

// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { COPY, COPY_EN } from '../../src/app/copy';
import { createEditorScreen } from '../../src/app/editorScreen';
import { setLanguage } from '../../src/app/lang';
import type { AppContext, Router, Screen } from '../../src/app/router';
import { RECORD_VIDEO_KEY } from '../../src/config';
import { initPhysics } from '../../src/physics/rapier';
import { useRecordingCanvas } from '../helpers/canvas';
import { course } from '../helpers/courses';
import { stubRecording, unstubRecording } from '../helpers/recording';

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
  setLanguage('ja');
  screen?.unmount();
  screen = null;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  unstubRecording();
  localStorage.clear();
  document.body.replaceChildren();
});

/** Opens the editor on an empty course and waits for the course to load. */
async function mountEditor() {
  const c = course([], { width: 160, height: 180, start: { x: 80, y: 3 }, goal: { x: 80, y: 21 } });
  const ctx = {
    repo: { get: async () => c },
    autosaver: { schedule: vi.fn(), flush: vi.fn(async () => undefined) },
    sound: { unlock: vi.fn() },
  } as unknown as AppContext;
  const router = { go: vi.fn() } as unknown as Router;
  screen = createEditorScreen(ctx, router, c.id);
  screen.mount(document.body);
  await new Promise((resolve) => setTimeout(resolve, 0));
  return { router };
}

const videoToggle = (): HTMLButtonElement | null => document.querySelector('[data-testid=video-toggle]');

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

describe('the language of the editor screen', () => {
  it('[REQ-LNG-02] the tray tabs and the tile names follow the language', async () => {
    setLanguage('en');
    await mountEditor();
    const tabs = [...document.querySelectorAll('.tray-tab')].map((tab) => tab.textContent);
    expect(tabs).toEqual([COPY_EN.tabFixed, COPY_EN.tabFree, COPY_EN.tabForce]);
    const tiles = [...document.querySelectorAll('.tile-label')].map((label) => label.textContent);
    expect(tiles).toEqual([COPY_EN.rect, COPY_EN.circle, COPY_EN.triangle]);
  });
});

describe('the video switch on the editor screen', () => {
  it('[REQ-RAC-12] the video switch toggles, shows its state, and is remembered', async () => {
    stubRecording();
    await mountEditor();
    const toggle = videoToggle()!;
    expect(toggle.getAttribute('aria-label')).toBe(COPY.video);
    // directly above ▶ はしらせる, in the left column
    expect(toggle.parentElement).toBe(document.querySelector('.editor-left'));
    expect(toggle.nextElementSibling).toBe(document.querySelector('.editor-run'));
    // off to begin with: a grey ○
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    expect(toggle.classList.contains('is-on')).toBe(false);
    expect(toggle.querySelector('.editor-btn-icon')!.textContent).toBe('○');
    expect(localStorage.getItem(RECORD_VIDEO_KEY)).toBeNull();

    toggle.click();
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    expect(toggle.classList.contains('is-on')).toBe(true);
    expect(toggle.querySelector('.editor-btn-icon')!.textContent).toBe('●'); // a red ● (style.css)
    expect(localStorage.getItem(RECORD_VIDEO_KEY)).toBe('1');

    // opening the editor again: still on
    screen!.unmount();
    screen = null;
    await mountEditor();
    expect(videoToggle()!.getAttribute('aria-pressed')).toBe('true');
    expect(videoToggle()!.classList.contains('is-on')).toBe(true);
    expect(videoToggle()!.querySelector('.editor-btn-icon')!.textContent).toBe('●');

    videoToggle()!.click();
    expect(videoToggle()!.getAttribute('aria-pressed')).toBe('false');
    expect(videoToggle()!.classList.contains('is-on')).toBe(false);
    expect(videoToggle()!.querySelector('.editor-btn-icon')!.textContent).toBe('○');
    expect(localStorage.getItem(RECORD_VIDEO_KEY)).toBe('0');
  });

  it('[REQ-RAC-12] besides the ○/● the switch says とる or とらない in words, under どうが', async () => {
    stubRecording();
    await mountEditor();
    const state = (): string | null | undefined => videoToggle()!.querySelector('.editor-video-state')?.textContent;
    const label = videoToggle()!.querySelector('.editor-btn-label')!;
    expect(label.textContent).toBe('どうが');
    expect(videoToggle()!.querySelector('.editor-video-state')).not.toBeNull();
    expect(label.nextElementSibling).toBe(videoToggle()!.querySelector('.editor-video-state'));
    expect(state()).toBe('とらない');
    videoToggle()!.click();
    expect(state()).toBe('とる');
    videoToggle()!.click();
    expect(state()).toBe('とらない');
    // the button's name stays どうが; on/off is told by aria-pressed, not by a changing name
    expect(videoToggle()!.getAttribute('aria-label')).toBe(COPY.video);
  });

  it('[REQ-RAC-12] there is no video switch where recording is not possible', async () => {
    await mountEditor(); // jsdom has no MediaRecorder
    expect(videoToggle()).toBeNull();
    expect(document.body.textContent).not.toContain(COPY.video);
    // the left column is otherwise as before, with ▶ はしらせる at its end
    expect(document.querySelector('.editor-left')!.lastElementChild).toBe(document.querySelector('.editor-run'));
  });

  it('[REQ-RAC-12] a browser with MediaRecorder but no captureStream or no usable type has no video switch either', async () => {
    stubRecording();
    unstubRecording(); // no captureStream on canvases
    await mountEditor();
    expect(videoToggle()).toBeNull();
    screen!.unmount();
    screen = null;

    stubRecording();
    vi.stubGlobal('MediaRecorder', class { static isTypeSupported = (): boolean => false; });
    await mountEditor();
    expect(videoToggle()).toBeNull();
  });
});

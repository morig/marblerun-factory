import { describe, expect, it, vi } from 'vitest';
import type { AppEnv } from '../../src/app/appEnv';
import { keepFullscreen, shouldKeepFullscreen, type FullscreenHost } from '../../src/app/fullscreen';

/** A FullscreenHost whose full screen is a flag: requesting sets it (or fails), and leave() clears it like the back gesture. */
function fakeHost(opts: { fail?: boolean } = {}) {
  const listeners = new Map<string, Array<() => void>>();
  const fire = (type: string) => {
    for (const listener of listeners.get(type) ?? []) listener();
  };
  let element: Element | null = null;
  const requestFullscreen = vi.fn(async () => {
    if (opts.fail) throw new TypeError('Fullscreen is not supported');
    element = {} as Element;
    fire('fullscreenchange');
  });
  const lockLandscape = vi.fn(async () => undefined);
  const host: FullscreenHost = {
    get fullscreenElement() {
      return element;
    },
    requestFullscreen,
    lockLandscape,
    addEventListener(type, listener) {
      listeners.set(type, [...(listeners.get(type) ?? []), listener]);
    },
  };
  const leave = () => {
    element = null;
    fire('fullscreenchange');
  };
  const touch = () => fire('pointerup');
  return { host, requestFullscreen, lockLandscape, leave, touch };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('full screen (DES-22)', () => {
  it('[REQ-APP-05] only the Android browser is kept full screen', () => {
    const env = (platform: AppEnv['platform'], installed: boolean): AppEnv => ({ platform, phone: true, installed });
    expect(shouldKeepFullscreen(env('android', false))).toBe(true);
    expect(shouldKeepFullscreen(env('android', true))).toBe(false); // the home screen app opens full screen by itself
    expect(shouldKeepFullscreen(env('ios', false))).toBe(false); // iPhone browsers cannot go full screen
    expect(shouldKeepFullscreen(env('other', false))).toBe(false);
  });

  it('[REQ-APP-05] asks for full screen at once, then locks landscape', async () => {
    const { host, requestFullscreen, lockLandscape } = fakeHost();
    keepFullscreen(host);
    expect(requestFullscreen).toHaveBeenCalledTimes(1); // inside the tap on 「このまま あそぶ」
    await settle();
    expect(lockLandscape).toHaveBeenCalledTimes(1);
  });

  it('[REQ-APP-05] after leaving full screen, the next touch asks again, only once', async () => {
    const { host, requestFullscreen, leave, touch } = fakeHost();
    keepFullscreen(host);
    await settle();
    touch(); // still full screen: nothing to do
    expect(requestFullscreen).toHaveBeenCalledTimes(1);
    leave();
    touch();
    expect(requestFullscreen).toHaveBeenCalledTimes(2);
    await settle();
    touch();
    expect(requestFullscreen).toHaveBeenCalledTimes(2);
  });

  it('[REQ-APP-05] a browser without full screen just keeps playing', async () => {
    const { host, requestFullscreen, lockLandscape, touch } = fakeHost({ fail: true });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(() => keepFullscreen(host)).not.toThrow();
    await settle();
    expect(lockLandscape).not.toHaveBeenCalled();
    touch(); // a failed request is tried again on the next touch, still without errors
    await settle();
    expect(requestFullscreen).toHaveBeenCalledTimes(2);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('[REQ-APP-05] keeping full screen a second time does nothing more', async () => {
    const { host, requestFullscreen, leave, touch } = fakeHost();
    keepFullscreen(host);
    keepFullscreen(host);
    expect(requestFullscreen).toHaveBeenCalledTimes(1);
    await settle();
    leave();
    touch();
    expect(requestFullscreen).toHaveBeenCalledTimes(2); // one listener, not two
  });
});

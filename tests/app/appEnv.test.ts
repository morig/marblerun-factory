import { describe, expect, it } from 'vitest';
import { detectAppEnv, shouldShowGuide, type EnvSource } from '../../src/app/appEnv';

const UA = {
  iphone:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1',
  android:
    'Mozilla/5.0 (Linux; Android 15; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36',
  ipad: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15',
  windows:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36',
};

/** An EnvSource whose media queries answer true only for the queries listed. */
function source(userAgent: string, matching: string[], over: Partial<EnvSource> = {}): EnvSource {
  return {
    userAgent,
    maxTouchPoints: matching.includes('(pointer: coarse)') ? 5 : 0,
    matchMedia: (query) => ({ matches: matching.includes(query) }),
    ...over,
  };
}

const COARSE = '(pointer: coarse)';

describe('detectAppEnv (DES-22)', () => {
  it('[REQ-APP-01] a phone browser gets the guide; the home screen app and a PC do not', () => {
    const safari = detectAppEnv(source(UA.iphone, [COARSE], { standalone: false }));
    expect(safari).toEqual({ platform: 'ios', phone: true, installed: false });
    expect(shouldShowGuide(safari)).toBe(true);

    const chrome = detectAppEnv(source(UA.android, [COARSE]));
    expect(chrome).toEqual({ platform: 'android', phone: true, installed: false });
    expect(shouldShowGuide(chrome)).toBe(true);

    const iphoneHome = detectAppEnv(source(UA.iphone, [COARSE], { standalone: true }));
    expect(iphoneHome.installed).toBe(true);
    expect(shouldShowGuide(iphoneHome)).toBe(false);

    const androidFullscreen = detectAppEnv(source(UA.android, [COARSE, '(display-mode: fullscreen)']));
    expect(androidFullscreen.installed).toBe(true);
    expect(shouldShowGuide(androidFullscreen)).toBe(false);

    const androidStandalone = detectAppEnv(source(UA.android, [COARSE, '(display-mode: standalone)']));
    expect(androidStandalone.installed).toBe(true);
    expect(shouldShowGuide(androidStandalone)).toBe(false);

    const pc = detectAppEnv(source(UA.windows, ['(pointer: fine)']));
    expect(pc).toEqual({ platform: 'other', phone: false, installed: false });
    expect(shouldShowGuide(pc)).toBe(false);
  });

  it('[REQ-APP-03] an iPad that says Macintosh is still iOS', () => {
    expect(detectAppEnv(source(UA.ipad, [COARSE])).platform).toBe('ios');
    // A real Mac has no touch points.
    expect(detectAppEnv(source(UA.ipad, ['(pointer: fine)'])).platform).toBe('other');
  });
});

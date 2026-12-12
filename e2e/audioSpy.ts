import type { Page } from '@playwright/test';

/** What the spy saw of the page's Web Audio use. */
export interface AudioStats {
  created: number;
  resumed: number;
  /** The frequency (Hz) each oscillator was given, in the order they were made. */
  hz: number[];
  /** The state of the last AudioContext made, or null if none was. */
  state: string | null;
}

/**
 * Wraps window.AudioContext before the page's scripts run, so a test can see whether and when the app made, resumed and played
 * through a context. The real context still does all the work. Call it, then reload the page (the script only applies to new loads).
 */
export async function installAudioSpy(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const stats = { created: 0, resumed: 0, hz: [] as number[] };
    let last: AudioContext | null = null;
    const Real = window.AudioContext;
    window.AudioContext = class extends Real {
      constructor(options?: AudioContextOptions) {
        super(options);
        stats.created++;
        last = this;
      }
      override resume(): Promise<void> {
        stats.resumed++;
        return super.resume();
      }
      override createOscillator(): OscillatorNode {
        const osc = super.createOscillator();
        const set = osc.frequency.setValueAtTime.bind(osc.frequency);
        osc.frequency.setValueAtTime = (hz, at) => {
          stats.hz.push(hz);
          return set(hz, at);
        };
        return osc;
      }
    };
    (window as unknown as { __audioSpy: () => AudioStats }).__audioSpy = () => ({ ...stats, hz: [...stats.hz], state: last?.state ?? null });
  });
}

/** Whether this browser has Web Audio at all. (Playwright's WebKit on Windows has none, so the app must stay silent there.) */
export function hasWebAudio(page: Page): Promise<boolean> {
  return page.evaluate(() => typeof window.AudioContext === 'function');
}

export function audioStats(page: Page): Promise<AudioStats> {
  return page.evaluate(() => (window as unknown as { __audioSpy: () => AudioStats }).__audioSpy());
}

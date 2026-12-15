import { describe, expect, it, vi } from 'vitest';
import { captureInstallPrompt } from '../../src/app/installPrompt';

/** A beforeinstallprompt event as Chrome sends it, with a prompt that answers `outcome`. */
function promptEvent(outcome: 'accepted' | 'dismissed') {
  const event = new Event('beforeinstallprompt', { cancelable: true });
  const prompt = vi.fn(async () => undefined);
  Object.assign(event, { prompt, userChoice: Promise.resolve({ outcome, platform: 'web' }) });
  return { event, prompt };
}

describe('captureInstallPrompt (DES-22)', () => {
  it('[REQ-APP-02] keeps the install prompt that arrived before anyone asked, and uses it once', async () => {
    const win = new EventTarget();
    const install = captureInstallPrompt(win as unknown as Window);
    expect(install.available).toBe(false);

    const { event, prompt } = promptEvent('accepted');
    win.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true); // Chrome's own mini bar stays away; the guide asks instead
    expect(install.available).toBe(true);

    await expect(install.prompt()).resolves.toBe('accepted');
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(install.available).toBe(false);
    await expect(install.prompt()).resolves.toBe('unavailable');
    expect(prompt).toHaveBeenCalledTimes(1);
  });

  it('[REQ-APP-02] knows when the app was installed', () => {
    const win = new EventTarget();
    const install = captureInstallPrompt(win as unknown as Window);
    const listener = vi.fn();
    install.subscribe(listener);
    win.dispatchEvent(new Event('appinstalled'));
    expect(install.installed).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('[REQ-APP-02] tells listeners when a prompt arrives, and stops when unsubscribed', () => {
    const win = new EventTarget();
    const install = captureInstallPrompt(win as unknown as Window);
    const listener = vi.fn();
    const unsubscribe = install.subscribe(listener);
    win.dispatchEvent(promptEvent('dismissed').event);
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    win.dispatchEvent(new Event('appinstalled'));
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

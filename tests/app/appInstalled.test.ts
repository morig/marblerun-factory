import { describe, expect, it, vi } from 'vitest';
import { watchAppInstalled } from '../../src/app/appInstalled';

describe('watchAppInstalled (DES-22)', () => {
  it('[REQ-APP-02] knows when the app was installed', () => {
    const win = new EventTarget();
    const install = watchAppInstalled(win as unknown as Window);
    const listener = vi.fn();
    install.subscribe(listener);
    expect(install.installed).toBe(false);
    win.dispatchEvent(new Event('appinstalled'));
    expect(install.installed).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('[REQ-APP-02] stops telling a listener once it unsubscribes', () => {
    const win = new EventTarget();
    const install = watchAppInstalled(win as unknown as Window);
    const listener = vi.fn();
    const unsubscribe = install.subscribe(listener);
    unsubscribe();
    win.dispatchEvent(new Event('appinstalled'));
    expect(listener).not.toHaveBeenCalled();
  });

  it('[REQ-APP-02] leaves Chrome\'s own install prompt alone (the app has no install button of its own)', () => {
    const win = new EventTarget();
    watchAppInstalled(win as unknown as Window);
    const event = new Event('beforeinstallprompt', { cancelable: true });
    win.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  });
});

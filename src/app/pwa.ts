import { registerSW } from 'virtual:pwa-register';

export { requestPersistentStorage } from '../storage/repository';

/**
 * Registers the service worker that precaches the whole app, so it starts offline (REQ-TEC-02, REQ-TEC-04).
 * registerType is 'autoUpdate' (vite.config.ts): a new version takes over by itself, reloading the page once.
 */
export function registerPwa(): void {
  registerSW({ immediate: true });
}

// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { parseRoute, Router, routeToHash, type AppContext, type Route } from '../../src/app/router';

describe('route <-> hash', () => {
  it('[REQ-CRS-04] maps each route to its URL hash and back', () => {
    expect(routeToHash({ name: 'list' })).toBe('#/');
    expect(routeToHash({ name: 'editor', courseId: 'abc' })).toBe('#/edit/abc');
    expect(routeToHash({ name: 'race', courseId: 'abc' })).toBe('#/race/abc');
    expect(parseRoute('#/')).toEqual({ name: 'list' });
    expect(parseRoute('#/edit/abc')).toEqual({ name: 'editor', courseId: 'abc' });
    expect(parseRoute('#/race/abc')).toEqual({ name: 'race', courseId: 'abc' });
  });

  it('[REQ-CRS-04] sends an empty, unknown or malformed hash to the list', () => {
    for (const hash of ['', '#', '#/', '#/nope', '#/edit', '#/edit/', '#/edit/a/b', '#/race/', 'edit/abc']) {
      expect(parseRoute(hash)).toEqual({ name: 'list' });
    }
  });

  it('[REQ-CRS-04] round-trips ids that need URL escaping', () => {
    const route = { name: 'editor', courseId: 'a b/c?#' } as const;
    expect(parseRoute(routeToHash(route))).toEqual(route);
  });
});

/** A Router over screens that only record their mounts, and a repo where every course exists. */
function startRouter(hash: string) {
  history.replaceState(null, '', hash);
  const mounts: string[] = [];
  const screen = (name: string) => () => ({ mount: () => void mounts.push(name), unmount: () => undefined });
  const ctx = { repo: { get: async () => ({}) } } as unknown as AppContext;
  const router = new Router(document.createElement('div'), ctx, {
    list: screen('list'),
    editor: screen('editor'),
    race: screen('race'),
  });
  router.start();
  return { router, mounts };
}

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const hashChanged = () => new Promise<void>((resolve) => window.addEventListener('hashchange', () => resolve(), { once: true }));

describe('Router history (DES-01)', () => {
  it('[REQ-APP-06] moving between screens does not add history entries', async () => {
    const { router, mounts } = startRouter('#/');
    await settle();
    const length = history.length;
    const routes: Route[] = [
      { name: 'editor', courseId: 'a' },
      { name: 'race', courseId: 'a' },
      { name: 'editor', courseId: 'a' },
    ];
    for (const route of routes) {
      router.go(route);
      await settle();
    }
    expect(history.length).toBe(length);
    expect(location.hash).toBe('#/edit/a');
    expect(mounts).toEqual(['list', 'editor', 'race', 'editor']);
  });

  it('[REQ-APP-06] a hashchange to the screen already shown does not show it again', async () => {
    const { mounts } = startRouter('#/race/b');
    await settle();
    expect(mounts).toEqual(['race']);
    // what the browser sends after BackGuard put the URL back on a back gesture
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    await settle();
    expect(mounts).toEqual(['race']);
  });

  it('[REQ-CRS-04] a hashchange to another screen still opens it', async () => {
    const { mounts } = startRouter('#/edit/c');
    await settle();
    const changed = hashChanged();
    location.hash = '#/race/c';
    await changed;
    await settle();
    expect(mounts).toEqual(['editor', 'race']);
  });
});


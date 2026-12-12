import { describe, expect, it } from 'vitest';
import { parseRoute, routeToHash } from '../../src/app/router';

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

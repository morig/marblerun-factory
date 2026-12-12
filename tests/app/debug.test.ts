// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setDebug } from '../../src/app/debug';

afterEach(() => {
  vi.unstubAllEnvs();
  delete window.__mr;
});

describe('setDebug', () => {
  it('exposes nothing outside the e2e build', () => {
    setDebug('ctx', { secret: true });
    expect(window.__mr).toBeUndefined();
  });

  it('puts the value on window.__mr in the e2e build', () => {
    vi.stubEnv('MODE', 'e2e');
    const ctx = { repo: 'r' };
    setDebug('ctx', ctx);
    setDebug('other', 1);
    expect(window.__mr).toEqual({ ctx, other: 1 });
    expect(window.__mr?.ctx).toBe(ctx);
  });
});

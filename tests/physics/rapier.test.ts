import { describe, expect, it } from 'vitest';
import { getRapier, initPhysics } from '../../src/physics/rapier';

describe('rapier init', () => {
  it('getRapier throws until initPhysics resolves, and initPhysics is memoized', async () => {
    expect(() => getRapier()).toThrow(/initPhysics/);
    const first = initPhysics();
    expect(initPhysics()).toBe(first);
    await first;
    expect(getRapier().World).toBeDefined();
    await expect(initPhysics()).resolves.toBeUndefined();
  });
});

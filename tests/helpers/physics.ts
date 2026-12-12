// Test-only helper: step a physics world n times and gather every event.
import type { PhysicsWorld, StepEvents } from '../../src/physics/world';

export function run(w: PhysicsWorld, n: number): StepEvents {
  const all: StepEvents = { hits: [], goalEnters: [], launches: [] };
  for (let i = 0; i < n; i++) {
    const ev = w.step();
    all.hits.push(...ev.hits);
    all.goalEnters.push(...ev.goalEnters);
    all.launches.push(...ev.launches);
  }
  return all;
}

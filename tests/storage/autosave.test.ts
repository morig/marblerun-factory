import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AUTOSAVE_DELAY_MS } from '../../src/config';
import { createCourse } from '../../src/model/course';
import type { Course } from '../../src/model/types';
import { Autosaver } from '../../src/storage/autosave';
import type { CourseRepository } from '../../src/storage/repository';

type Put = [Course, string | undefined];

function fakeRepo(opts: { putImpl?: () => Promise<void> } = {}): CourseRepository & { puts: Put[] } {
  const puts: Put[] = [];
  return {
    puts,
    list: async () => [],
    get: async () => null,
    put: async (course, thumbnail) => {
      puts.push([course, thumbnail]);
      await opts.putImpl?.();
    },
    remove: async () => {},
    nextSeq: async () => 1,
  };
}

const c1 = createCourse(1, { id: 'c1', now: 1 });
const c2 = { ...c1, updatedAt: 2 };
const c3 = { ...c1, updatedAt: 3 };

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('Autosaver', () => {
  it('[REQ-CRS-04][REQ-TEC-03] autosave batches changes made within 500 ms into one save of the latest course', async () => {
    const repo = fakeRepo();
    const s = new Autosaver(repo, () => 'thumb', 500);
    s.schedule(c1);
    s.schedule(c2);
    s.schedule(c3);
    await vi.advanceTimersByTimeAsync(499);
    expect(repo.puts).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(repo.puts).toEqual([[c3, 'thumb']]);
  });

  it('[REQ-CRS-04] the delay defaults to AUTOSAVE_DELAY_MS and restarts on every change', async () => {
    const repo = fakeRepo();
    const s = new Autosaver(repo, () => undefined);
    s.schedule(c1);
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS - 1);
    s.schedule(c2);
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS - 1);
    expect(repo.puts).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(repo.puts).toEqual([[c2, undefined]]);
  });

  it('[REQ-TEC-02] flush saves the pending course immediately (used when the app is hidden)', async () => {
    const repo = fakeRepo();
    const s = new Autosaver(repo, () => undefined, 500);
    s.schedule(c1);
    await s.flush();
    expect(repo.puts).toEqual([[c1, undefined]]);
    await vi.advanceTimersByTimeAsync(600);
    expect(repo.puts).toHaveLength(1);
  });

  it('[REQ-TEC-02] flush with nothing pending does not save, and a schedule after a flush starts a new delay', async () => {
    const repo = fakeRepo();
    const s = new Autosaver(repo, () => 'thumb', 500);
    await s.flush();
    expect(repo.puts).toHaveLength(0);
    s.schedule(c1);
    await s.flush();
    s.schedule(c2);
    await vi.advanceTimersByTimeAsync(499);
    expect(repo.puts).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(repo.puts).toEqual([[c1, 'thumb'], [c2, 'thumb']]);
  });

  it('[REQ-CRS-04] flush waits until the repository has finished saving', async () => {
    let finish = (): void => {};
    const repo = fakeRepo({ putImpl: () => new Promise<void>((resolve) => { finish = resolve; }) });
    const s = new Autosaver(repo, () => undefined, 500);
    s.schedule(c1);
    let done = false;
    const flushed = s.flush().then(() => { done = true; });
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toBe(false);
    finish();
    await flushed;
    expect(done).toBe(true);
  });

  it('[REQ-TEC-08] a thumbnail that cannot be made does not stop the course from being saved', async () => {
    const repo = fakeRepo();
    const s = new Autosaver(repo, () => { throw new Error('no canvas'); }, 500);
    s.schedule(c1);
    await s.flush();
    expect(repo.puts).toEqual([[c1, undefined]]);
  });

  it('[REQ-TEC-02] a failed save is logged, not thrown, and the next change is saved as usual', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    let fail = true;
    const repo = fakeRepo({ putImpl: async () => { if (fail) throw new Error('quota'); } });
    const s = new Autosaver(repo, () => undefined, 500);
    s.schedule(c1);
    await expect(s.flush()).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
    fail = false;
    s.schedule(c2);
    await vi.advanceTimersByTimeAsync(500);
    expect(repo.puts.at(-1)).toEqual([c2, undefined]);
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

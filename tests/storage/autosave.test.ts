import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AUTOSAVE_DELAY_MS } from '../../src/config';
import { createCourse } from '../../src/model/course';
import type { Course } from '../../src/model/types';
import { Autosaver } from '../../src/storage/autosave';
import { IdbCourseRepository, type CourseRepository } from '../../src/storage/repository';

type Put = [Course, string | undefined];

function fakeRepo(opts: { putImpl?: (course: Course) => Promise<void> } = {}): CourseRepository & { puts: Put[] } {
  const puts: Put[] = [];
  return {
    puts,
    list: async () => [],
    get: async () => null,
    put: async (course, thumbnail) => {
      puts.push([course, thumbnail]);
      await opts.putImpl?.(course);
    },
    remove: async () => {},
    putThumbnail: async () => undefined,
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

describe('Autosaver with several courses', () => {
  const x1 = createCourse(1, { id: 'x', now: 1 });
  const x2 = { ...x1, updatedAt: 2 };
  const y1 = createCourse(2, { id: 'y', now: 1 });
  const y2 = { ...y1, updatedAt: 2 };

  it('[REQ-CRS-04][REQ-TEC-02] scheduling another course saves the pending one first, so no edit is lost', async () => {
    const repo = fakeRepo();
    const s = new Autosaver(repo, (c) => `thumb-${c.id}`, 500);
    s.schedule(x1);
    s.schedule(x2);
    await vi.advanceTimersByTimeAsync(100);
    expect(repo.puts).toHaveLength(0);
    s.schedule(y1); // the child opened another course within 500 ms
    await vi.advanceTimersByTimeAsync(0);
    expect(repo.puts).toEqual([[x2, 'thumb-x']]);
    s.schedule(y2);
    await vi.advanceTimersByTimeAsync(499);
    expect(repo.puts).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(repo.puts).toEqual([[x2, 'thumb-x'], [y2, 'thumb-y']]);
  });

  it('[REQ-TEC-02] the earlier course is written before the later one, even when its save is slow', async () => {
    let finishX = (): void => {};
    const repo = fakeRepo({
      putImpl: (course) => (course.id === 'x' ? new Promise<void>((resolve) => { finishX = resolve; }) : Promise.resolve()),
    });
    const s = new Autosaver(repo, () => undefined, 500);
    s.schedule(x2);
    s.schedule(y2);
    const flushed = s.flush();
    await vi.advanceTimersByTimeAsync(0);
    expect(repo.puts.map(([c]) => c.id)).toEqual(['x']); // y waits for x
    finishX();
    await flushed;
    expect(repo.puts).toEqual([[x2, undefined], [y2, undefined]]);
  });
});

describe('Autosaver on top of the IndexedDB repository', () => {
  it('[REQ-TEC-08] a course the repository refuses is logged and skipped, and the next valid one is still saved', async () => {
    vi.useRealTimers(); // fake-indexeddb schedules with real timers
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const repo = new IdbCourseRepository(`autosave-db-${Date.now()}`);
    const good = createCourse(1, { id: 'a', now: 1 });
    const bad = { ...good, updatedAt: 2, parts: [...good.parts, { ...good.parts[0], id: 'second-start' }] };
    const s = new Autosaver(repo, () => 'thumb', 500);
    s.schedule(good);
    await s.flush();
    s.schedule(bad);
    await expect(s.flush()).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(await repo.get('a')).toEqual(good);
    const better = { ...good, updatedAt: 3 };
    s.schedule(better);
    await s.flush();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(await repo.get('a')).toEqual(better);
  });
});

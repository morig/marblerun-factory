import 'fake-indexeddb/auto';
import { createStore, get, set } from 'idb-keyval';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PART_MAX_SIZE } from '../../src/config';
import { CourseParseError, createCourse, createPart } from '../../src/model/course';
import type { Course } from '../../src/model/types';
import { IdbCourseRepository, requestPersistentStorage, type CourseRepository } from '../../src/storage/repository';

let counter = 0;
const dbName = (): string => `test-db-${++counter}`;
const rawStore = (name: string) => createStore(name, 'kv');

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('IdbCourseRepository', () => {
  it('[REQ-CRS-04] stores several courses and lists them newest first with thumbnails', async () => {
    const r = new IdbCourseRepository(dbName());
    await r.put(createCourse(1, { id: 'a', now: 1 }), 'data:a');
    await r.put(createCourse(2, { id: 'b', now: 2 }));
    expect(await r.list()).toEqual([
      { id: 'b', seq: 2, updatedAt: 2, thumbnail: null },
      { id: 'a', seq: 1, updatedAt: 1, thumbnail: 'data:a' },
    ]);
    expect(await r.nextSeq()).toBe(3);
  });

  it('[REQ-TEC-02] data survives a new repository instance', async () => {
    const name = dbName();
    const saved = createCourse(1, { id: 'a' });
    await new IdbCourseRepository(name).put(saved);
    expect(await new IdbCourseRepository(name).get('a')).toEqual(saved);
  });

  it('[REQ-TEC-08] corrupted entries are skipped instead of breaking the list', async () => {
    const name = dbName();
    const r = new IdbCourseRepository(name);
    await r.put(createCourse(1, { id: 'a' }));
    await set('course:x', { broken: true }, rawStore(name));
    await set('course:y', { ...createCourse(9, { id: 'y' }), schemaVersion: 2 }, rawStore(name));
    expect((await r.list()).map((i) => i.id)).toEqual(['a']);
    expect(await r.get('x')).toBeNull();
    expect(await r.get('y')).toBeNull();
  });

  it('[REQ-TEC-08] a corrupted course does not count towards the next number', async () => {
    const name = dbName();
    const r = new IdbCourseRepository(name);
    await r.put(createCourse(5, { id: 'a' }));
    await r.put(createCourse(2, { id: 'b' }));
    await set('course:x', { ...createCourse(99, { id: 'x' }), width: 0 }, rawStore(name));
    expect(await r.nextSeq()).toBe(6);
  });

  it('[REQ-CRS-04] get returns null for an unknown id', async () => {
    expect(await new IdbCourseRepository(dbName()).get('nope')).toBeNull();
  });

  it('[REQ-CRS-04] remove deletes the course and its thumbnail; an empty repository starts at seq 1', async () => {
    const name = dbName();
    const r = new IdbCourseRepository(name);
    expect(await r.nextSeq()).toBe(1);
    await r.put(createCourse(1, { id: 'a' }), 'data:a');
    await r.remove('a');
    expect(await r.list()).toEqual([]);
    expect(await r.get('a')).toBeNull();
    expect(await get('thumb-square:a', rawStore(name))).toBeUndefined();
    expect(await r.nextSeq()).toBe(1);
  });

  // Thumbnails from before: wide under thumb: (until revision 7), tall under thumb-tall: (revision 7). Revision 8 made them square.
  const OLD_KEYS = ['thumb:a', 'thumb-tall:a'];

  it('[REQ-CRS-04] a thumbnail saved before revision 8 (wide or tall) is not listed, and goes away when a new one is saved', async () => {
    const name = dbName();
    const r = new IdbCourseRepository(name);
    const c = createCourse(1, { id: 'a', now: 1 });
    await r.put(c);
    for (const key of OLD_KEYS) await set(key, 'data:old', rawStore(name));
    expect(await r.list()).toEqual([{ id: 'a', seq: 1, updatedAt: 1, thumbnail: null }]);
    await r.put(c, 'data:square');
    expect(await r.list()).toEqual([{ id: 'a', seq: 1, updatedAt: 1, thumbnail: 'data:square' }]);
    expect(await get('thumb-square:a', rawStore(name))).toBe('data:square');
    for (const key of OLD_KEYS) expect(await get(key, rawStore(name))).toBeUndefined();
  });

  it('[REQ-CRS-04] putThumbnail saves only the thumbnail, and clears the ones from before revision 8', async () => {
    const name = dbName();
    const r = new IdbCourseRepository(name);
    const c = createCourse(1, { id: 'a', now: 1 });
    await r.put(c);
    for (const key of OLD_KEYS) await set(key, 'data:old', rawStore(name));
    await set('course:a', { ...c, updatedAt: 5 }, rawStore(name)); // saved meanwhile, e.g. by the editor
    await r.putThumbnail('a', 'data:square');
    expect(await r.list()).toEqual([{ id: 'a', seq: 1, updatedAt: 5, thumbnail: 'data:square' }]); // the course is not written back
    for (const key of OLD_KEYS) expect(await get(key, rawStore(name))).toBeUndefined();
  });

  it('[REQ-CRS-04] remove also deletes the thumbnails from before revision 8', async () => {
    const name = dbName();
    const r = new IdbCourseRepository(name);
    await r.put(createCourse(1, { id: 'a' }));
    for (const key of OLD_KEYS) await set(key, 'data:old', rawStore(name));
    await r.remove('a');
    for (const key of OLD_KEYS) expect(await get(key, rawStore(name))).toBeUndefined();
  });

  it('[REQ-CRS-04] saving without a thumbnail keeps the old one; saving with one replaces it', async () => {
    const r = new IdbCourseRepository(dbName());
    const c = createCourse(1, { id: 'a', now: 1 });
    await r.put(c, 'data:old');
    await r.put({ ...c, updatedAt: 2 });
    expect(await r.list()).toEqual([{ id: 'a', seq: 1, updatedAt: 2, thumbnail: 'data:old' }]);
    await r.put({ ...c, updatedAt: 3 }, 'data:new');
    expect(await r.list()).toEqual([{ id: 'a', seq: 1, updatedAt: 3, thumbnail: 'data:new' }]);
  });

  it('[REQ-CRS-04] the list is ordered by updatedAt, then by seq, both newest first', async () => {
    const r = new IdbCourseRepository(dbName());
    await r.put(createCourse(1, { id: 'a', now: 5 }));
    await r.put(createCourse(3, { id: 'c', now: 5 }));
    await r.put(createCourse(2, { id: 'b', now: 9 }));
    await r.put(createCourse(4, { id: 'd', now: 1 }));
    expect((await r.list()).map((i) => i.id)).toEqual(['b', 'c', 'a', 'd']);
  });

  it('[REQ-TEC-08] put refuses a course that could not be read back, and keeps the last valid version and its thumbnail', async () => {
    const name = dbName();
    const r = new IdbCourseRepository(name);
    const good = createCourse(1, { id: 'a', now: 1 });
    await r.put(good, 'data:good');
    const [start] = good.parts;
    const rect = createPart({ kind: 'shape', shape: 'rect', mobility: 'fixed' }, { x: 1, y: 1 }, 'r');
    const invalid: Course[] = [
      { ...good, parts: [...good.parts, { ...rect, w: PART_MAX_SIZE + 1 }] },
      { ...good, parts: [...good.parts, { ...start, id: 'second-start' }] },
      { ...good, parts: [...good.parts, { ...rect, id: start.id }] },
      { ...good, width: Number.NaN },
    ];
    for (const bad of invalid) {
      await expect(r.put({ ...bad, updatedAt: 2 }, 'data:bad')).rejects.toBeInstanceOf(CourseParseError);
      await expect(r.put({ ...bad, updatedAt: 2 })).rejects.toBeInstanceOf(CourseParseError);
    }
    expect(await r.get('a')).toEqual(good);
    expect(await r.list()).toEqual([{ id: 'a', seq: 1, updatedAt: 1, thumbnail: 'data:good' }]);
  });

  it('[REQ-TEC-08] put of a new invalid course writes nothing at all', async () => {
    const name = dbName();
    const r = new IdbCourseRepository(name);
    const bad = { ...createCourse(1, { id: 'z' }), height: 0 };
    await expect(r.put(bad, 'data:bad')).rejects.toBeInstanceOf(CourseParseError);
    expect(await get('course:z', rawStore(name))).toBeUndefined();
    expect(await get('thumb-square:z', rawStore(name))).toBeUndefined();
    expect(await r.list()).toEqual([]);
    expect(await r.nextSeq()).toBe(1);
  });

  it('[REQ-TEC-03] the IndexedDB implementation is usable wherever a CourseRepository is expected', () => {
    const r: CourseRepository = new IdbCourseRepository(dbName());
    expect(typeof r.list).toBe('function');
  });
});

describe('requestPersistentStorage', () => {
  it('[REQ-TEC-02] resolves to what navigator.storage.persist() answers', async () => {
    const persist = vi.fn().mockResolvedValue(true);
    vi.stubGlobal('navigator', { storage: { persist } });
    expect(await requestPersistentStorage()).toBe(true);
    expect(persist).toHaveBeenCalledTimes(1);
    persist.mockResolvedValue(false);
    expect(await requestPersistentStorage()).toBe(false);
  });

  it('[REQ-TEC-02] resolves to false, without throwing, when persist is missing or rejects', async () => {
    vi.stubGlobal('navigator', {});
    expect(await requestPersistentStorage()).toBe(false);
    vi.stubGlobal('navigator', { storage: {} });
    expect(await requestPersistentStorage()).toBe(false);
    vi.stubGlobal('navigator', { storage: { persist: vi.fn().mockRejectedValue(new Error('denied')) } });
    expect(await requestPersistentStorage()).toBe(false);
    vi.stubGlobal('navigator', { storage: { persist: vi.fn(() => { throw new Error('sync'); }) } });
    expect(await requestPersistentStorage()).toBe(false);
  });
});

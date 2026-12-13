// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RECORD_VIDEO_KEY } from '../../src/config';
import { loadRecordVideo, saveRecordVideo } from '../../src/storage/prefs';

/** A Storage that keeps strings in a Map. */
function memoryStorage(initial: Record<string, string> = {}): Storage & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial));
  return {
    data,
    get length() { return data.size; },
    clear: () => data.clear(),
    getItem: (key: string) => data.get(key) ?? null,
    key: (index: number) => [...data.keys()][index] ?? null,
    removeItem: (key: string) => void data.delete(key),
    setItem: (key: string, value: string) => void data.set(key, value),
  };
}

/** A Storage whose every use throws, like localStorage in some private modes. */
function brokenStorage(): Storage {
  const fail = (): never => {
    throw new DOMException('denied', 'SecurityError');
  };
  return { length: 0, clear: fail, getItem: fail, key: fail, removeItem: fail, setItem: fail };
}

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('the video switch setting (DES-21)', () => {
  it('[REQ-RAC-12] remembers the video switch, off by default', () => {
    const storage = memoryStorage();
    expect(RECORD_VIDEO_KEY).toBe('marblerun:recordVideo');
    expect(loadRecordVideo(storage)).toBe(false);
    saveRecordVideo(true, storage);
    expect(storage.data.get('marblerun:recordVideo')).toBe('1');
    expect(loadRecordVideo(storage)).toBe(true);
    saveRecordVideo(false, storage);
    expect(storage.data.get('marblerun:recordVideo')).toBe('0');
    expect(loadRecordVideo(storage)).toBe(false);
  });

  it('[REQ-RAC-12] anything but "1" counts as off', () => {
    for (const value of ['0', '', 'true', 'on', '2', '1 ']) {
      expect(loadRecordVideo(memoryStorage({ 'marblerun:recordVideo': value }))).toBe(false);
    }
    expect(loadRecordVideo(memoryStorage({ 'marblerun:recordVideo': '1' }))).toBe(true);
  });

  it('[REQ-RAC-12] a storage that throws counts as off and does not throw', () => {
    const storage = brokenStorage();
    expect(() => loadRecordVideo(storage)).not.toThrow();
    expect(loadRecordVideo(storage)).toBe(false);
    expect(() => saveRecordVideo(true, storage)).not.toThrow();
    expect(() => saveRecordVideo(false, storage)).not.toThrow();
  });

  it('[REQ-RAC-12] no storage at all counts as off and does not throw', () => {
    expect(loadRecordVideo(null)).toBe(false);
    expect(() => saveRecordVideo(true, null)).not.toThrow();
  });

  it('[REQ-RAC-12] by default it uses localStorage', () => {
    expect(loadRecordVideo()).toBe(false);
    saveRecordVideo(true);
    expect(localStorage.getItem('marblerun:recordVideo')).toBe('1');
    expect(loadRecordVideo()).toBe(true);
    saveRecordVideo(false);
    expect(loadRecordVideo()).toBe(false);
  });

  it('[REQ-RAC-12] if even reaching localStorage throws, the default storage counts as off and does not throw', () => {
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    expect(() => loadRecordVideo()).not.toThrow();
    expect(loadRecordVideo()).toBe(false);
    expect(() => saveRecordVideo(true)).not.toThrow();
  });
});

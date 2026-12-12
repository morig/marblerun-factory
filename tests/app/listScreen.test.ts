// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createListScreen } from '../../src/app/listScreen';
import type { AppContext, Router } from '../../src/app/router';
import { SoundPlayer } from '../../src/audio/sound';
import type { CourseListItem, CourseRepository } from '../../src/storage/repository';

/** repo と autosaver の呼び出し順を log に残す偽物。 */
function setup(items: CourseListItem[]) {
  const log: string[] = [];
  let current = items;
  const repo: CourseRepository = {
    list: async () => {
      log.push('list');
      return current;
    },
    get: async () => null,
    put: async () => undefined,
    remove: async (id) => {
      log.push(`remove:${id}`);
      current = current.filter((i) => i.id !== id);
    },
    nextSeq: async () => 1,
  };
  const ctx = {
    repo,
    autosaver: { flush: async () => void log.push('flush') },
    sound: new SoundPlayer(() => null), // 音なし
  } as unknown as AppContext;
  const go = vi.fn();
  const router = { go } as unknown as Router;
  const root = document.createElement('div');
  document.body.append(root);
  const screen = createListScreen(ctx, router);
  screen.mount(root);
  return { log, go, root, screen };
}

const item = (id: string, seq: number, thumbnail: string | null = null): CourseListItem => ({
  id, seq, updatedAt: seq, thumbnail,
});

const settle = () => new Promise<void>((r) => setTimeout(r, 0));

afterEach(() => {
  document.body.replaceChildren();
});

describe('list screen', () => {
  it('[REQ-CRS-04] shows one card per course with its number, and a placeholder when there is no thumbnail', async () => {
    const { root } = setup([item('a', 2, 'data:image/jpeg;base64,xx'), item('b', 1)]);
    await settle();
    const cards = root.querySelectorAll('[data-testid="course-card"]');
    expect(cards).toHaveLength(2);
    expect(cards[0]?.textContent).toContain('2');
    expect(cards[0]?.querySelector('img')).not.toBeNull();
    expect(cards[1]?.textContent).toContain('1');
    expect(cards[1]?.querySelector('img')).toBeNull();
  });

  it('[REQ-CRS-04] tapping a card opens that course in the editor', async () => {
    const { root, go } = setup([item('a', 1)]);
    await settle();
    root.querySelector<HTMLButtonElement>('.course-open')?.click();
    expect(go).toHaveBeenCalledWith({ name: 'editor', courseId: 'a' });
  });

  it('[REQ-CRS-04] flushes pending autosave before removing, so the course cannot come back', async () => {
    const { root, log } = setup([item('a', 1)]);
    await settle();
    root.querySelector<HTMLButtonElement>('.course-delete')?.click();
    const dialog = root.querySelector('[role="dialog"]');
    expect(dialog).not.toBeNull();
    log.length = 0;
    dialog?.querySelector<HTMLButtonElement>('.btn-danger')?.click();
    await settle();
    expect(log.slice(0, 2)).toEqual(['flush', 'remove:a']);
    expect(root.querySelectorAll('[data-testid="course-card"]')).toHaveLength(0);
    expect(root.querySelector('[role="dialog"]')).toBeNull();
  });

  it('[REQ-CRS-04] cancelling the confirmation keeps the course and removes nothing', async () => {
    const { root, log } = setup([item('a', 1)]);
    await settle();
    root.querySelector<HTMLButtonElement>('.course-delete')?.click();
    log.length = 0;
    root.querySelector<HTMLButtonElement>('[role="dialog"] .btn:not(.btn-danger)')?.click();
    await settle();
    expect(log).toEqual([]);
    expect(root.querySelector('[role="dialog"]')).toBeNull();
    expect(root.querySelectorAll('[data-testid="course-card"]')).toHaveLength(1);
  });
});

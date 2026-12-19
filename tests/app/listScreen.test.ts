// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GUIDE_COPY } from '../../src/app/guideCopy';
import { createListScreen } from '../../src/app/listScreen';
import type { AppContext, Router } from '../../src/app/router';
import { SoundPlayer } from '../../src/audio/sound';
import { createCourse } from '../../src/model/course';
import type { Course } from '../../src/model/types';
import type { CourseListItem, CourseRepository } from '../../src/storage/repository';

// jsdom has no 2D canvas, so the real thumbnail cannot be drawn here: stand in for it.
vi.mock('../../src/app/thumbnail', () => ({ makeThumbnail: (course: Course) => `data:made-${course.id}` }));

/** repo と autosaver の呼び出し順を log に残す偽物。 */
function setup(items: CourseListItem[], installGuide?: () => void, courses: Course[] = []) {
  const log: string[] = [];
  let current = items;
  const repo: CourseRepository = {
    list: async () => {
      log.push('list');
      return current;
    },
    get: async (id) => courses.find((c) => c.id === id) ?? null,
    put: async () => undefined,
    putThumbnail: async (id, thumbnail) => {
      log.push(`putThumbnail:${id}:${thumbnail}`);
    },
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
    installGuide,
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

  it('[REQ-CRS-04] a course without a thumbnail gets one made and saved, and the card shows it', async () => {
    // e.g. a course saved before revision 7, whose thumbnail was wide
    const { root, log } = setup([item('a', 2, 'data:kept'), item('b', 1)], undefined, [createCourse(2, { id: 'a' }), createCourse(1, { id: 'b' })]);
    await settle();
    await settle();
    expect(log.filter((l) => l.startsWith('putThumbnail'))).toEqual(['putThumbnail:b:data:made-b']); // only the one that had none
    const imgs = [...root.querySelectorAll<HTMLImageElement>('[data-testid="course-card"] img')].map((i) => i.getAttribute('src'));
    expect(imgs).toEqual(['data:kept', 'data:made-b']);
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

  it('[REQ-APP-01] the list has the add-to-home-screen button only when the guide is offered', () => {
    const installGuide = vi.fn();
    const { root } = setup([], installGuide);
    const open = root.querySelector<HTMLButtonElement>('[data-testid="open-install-guide"]');
    expect(open).not.toBeNull();
    expect(open!.textContent).toBe(GUIDE_COPY.openButton);
    open!.click();
    expect(installGuide).toHaveBeenCalledTimes(1);

    document.body.replaceChildren();
    const plain = setup([]);
    expect(plain.root.querySelector('[data-testid="open-install-guide"]')).toBeNull();
  });
});

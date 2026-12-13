// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { COPY } from '../../src/app/copy';
import { showResult } from '../../src/app/resultOverlay';
import type { RaceResultEntry } from '../../src/sim/raceSim';

const entries: RaceResultEntry[] = [
  { marble: 3, color: '#43a047', status: 'finished', rank: 1 },
  { marble: 0, color: '#e53935', status: 'finished', rank: 2 },
  { marble: 5, color: '#fb8c00', status: 'unranked', rank: null },
  { marble: 1, color: '#1e88e5', status: 'out', rank: null },
];

function setup(list: RaceResultEntry[] = entries, video?: Parameters<typeof showResult>[3]) {
  const root = document.createElement('div');
  document.body.append(root);
  const handlers = { again: vi.fn(), edit: vi.fn() };
  const close = showResult(root, list, handlers, video);
  return { root, handlers, close };
}

/** A recorded video that is not ready yet: `finish(blob)` is the moment the recorder hands it over. */
function pendingVideo() {
  let finish: (blob: Blob | null) => void = () => undefined;
  const ready = new Promise<Blob | null>((resolve) => (finish = resolve));
  const save = vi.fn(async (_blob: Blob): Promise<void> => undefined);
  return { video: { ready, save }, finish, save };
}

/** Lets the promises of a finished save run their follow-up. */
const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

const saveButton = (root: HTMLElement): HTMLButtonElement | null => root.querySelector('[data-testid=save-video]');

const buttonNamed = (root: HTMLElement, name: string): HTMLButtonElement =>
  [...root.querySelectorAll('button')].find((b) => b.textContent === name)!;

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe('showResult', () => {
  it('[REQ-RAC-08] shows けっか with one row per entry, in the order given, each with its status and colour', () => {
    const { root } = setup();
    expect(root.querySelector('h2')?.textContent).toBe(COPY.result);
    const rows = [...root.querySelectorAll<HTMLElement>('[data-testid=result-row]')];
    expect(rows.map((r) => r.dataset.status)).toEqual(['finished', 'finished', 'unranked', 'out']);
    expect(rows.map((r) => r.dataset.color)).toEqual(entries.map((e) => e.color));
  });

  it('[REQ-RAC-08] finished rows show their rank; unranked and out rows show no numeral', () => {
    const { root } = setup();
    const rows = [...root.querySelectorAll<HTMLElement>('[data-testid=result-row]')];
    expect(rows.map((r) => r.textContent)).toEqual(['1', '2', '', '']);
  });

  it('[REQ-RAC-08] もういっかい and なおす call their handlers, and only once', () => {
    const { root, handlers } = setup();
    const again = buttonNamed(root, COPY.again);
    again.click();
    again.click();
    buttonNamed(root, COPY.edit).click();
    expect(handlers.again).toHaveBeenCalledTimes(1);
    expect(handlers.edit).not.toHaveBeenCalled();
  });

  it('the returned function removes the overlay', () => {
    const { root, close } = setup();
    expect(root.querySelector('.result-backdrop')).not.toBeNull();
    close();
    expect(root.querySelector('.result-backdrop')).toBeNull();
    expect(root.children).toHaveLength(0);
  });

  it('an empty result still shows the title and both buttons', () => {
    const { root } = setup([]);
    expect(root.querySelectorAll('[data-testid=result-row]')).toHaveLength(0);
    expect(buttonNamed(root, COPY.again)).toBeDefined();
    expect(buttonNamed(root, COPY.edit)).toBeDefined();
  });
});

describe('showResult with a recorded video', () => {
  it('[REQ-RAC-14] the save button waits for the video, then saves it each time it is pressed', async () => {
    const { video, finish, save } = pendingVideo();
    const { root, handlers } = setup(entries, video);
    const button = saveButton(root)!;
    // the recording is not finished yet: the button says the video is being made, and cannot be pressed
    expect(button.textContent).toBe('どうがを じゅんびちゅう');
    expect(button.disabled).toBe(true);
    button.click();
    expect(save).not.toHaveBeenCalled();

    const blob = new Blob(['video']);
    finish(blob);
    await video.ready;
    expect(saveButton(root)).toBe(button);
    expect(button.disabled).toBe(false);
    expect(button.textContent).toBe(COPY.saveVideo);

    button.click();
    await settled();
    button.click();
    await settled();
    button.click();
    expect(save).toHaveBeenCalledTimes(3); // as often as it is pressed (one save at a time), each time inside the press itself
    expect(save).toHaveBeenNthCalledWith(1, blob);
    expect(save).toHaveBeenNthCalledWith(3, blob);
    await settled();
    // saving is not the "only once" kind of button: もういっかい and なおす are still there and still count once
    buttonNamed(root, COPY.again).click();
    expect(handlers.again).toHaveBeenCalledTimes(1);
    button.click();
    expect(save).toHaveBeenCalledTimes(4);
  });

  it('[REQ-RAC-14] when the video is ready the button keeps its width, so the shorter words do not move the buttons beside it', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(DOMRect.fromRect({ width: 240.5, height: 56 }));
    const { video, finish } = pendingVideo();
    const { root } = setup(entries, video);
    expect(saveButton(root)!.style.minWidth).toBe('');
    finish(new Blob(['video']));
    await video.ready;
    expect(saveButton(root)!.textContent).toBe(COPY.saveVideo);
    expect(saveButton(root)!.style.minWidth).toBe('240.5px'); // exactly as wide as it was with どうがを じゅんびちゅう
  });

  it('[REQ-RAC-14] pressing save again while a save is still open does nothing; once it is over the button works again', async () => {
    const { video, finish, save } = pendingVideo();
    let finishSave: () => void = () => undefined;
    save.mockImplementationOnce(() => new Promise<void>((resolve) => (finishSave = resolve))); // the share sheet stays open
    const { root } = setup(entries, video);
    const blob = new Blob(['video']);
    finish(blob);
    await video.ready;
    const button = saveButton(root)!;

    button.click();
    button.click(); // a quick double tap by a child: the second must not open a second share
    button.click();
    expect(save).toHaveBeenCalledTimes(1);
    await settled();
    button.click(); // the sheet is still open
    expect(save).toHaveBeenCalledTimes(1);
    expect(button.disabled).toBe(false); // the button looks the same: it just waits for the sheet

    finishSave();
    await settled();
    button.click();
    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenNthCalledWith(2, blob);
  });

  it('[REQ-RAC-14] a video that was finished before the result came (a recording that hit its time limit) can be saved at once', async () => {
    const save = vi.fn(async (_blob: Blob): Promise<void> => undefined);
    const blob = new Blob(['video']);
    const { root } = setup(entries, { ready: Promise.resolve(blob), save });
    await settled();
    const button = saveButton(root)!;
    expect(button.disabled).toBe(false);
    button.click();
    expect(save).toHaveBeenCalledWith(blob);
  });

  it('[REQ-RAC-14] the save button goes away when there is no video', async () => {
    const { video, finish, save } = pendingVideo();
    const { root } = setup(entries, video);
    expect(saveButton(root)).not.toBeNull();
    finish(null); // the recording failed or was thrown away
    await video.ready;
    expect(saveButton(root)).toBeNull();
    expect(root.textContent).not.toContain(COPY.saveVideo);
    expect(buttonNamed(root, COPY.again)).toBeDefined(); // the rest of the result stays
    expect(buttonNamed(root, COPY.edit)).toBeDefined();
    expect(save).not.toHaveBeenCalled();
  });

  it('[REQ-RAC-14] a save that fails is told on the console and can be tried again', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { video, finish, save } = pendingVideo();
    save.mockRejectedValueOnce(new Error('disk full'));
    const { root } = setup(entries, video);
    finish(new Blob(['video']));
    await video.ready;
    saveButton(root)!.click();
    await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(1));
    expect(saveButton(root)!.disabled).toBe(false);
    saveButton(root)!.click();
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('[REQ-RAC-14] without a video there is no save button', () => {
    const { root } = setup();
    expect(saveButton(root)).toBeNull();
    expect(root.textContent).not.toContain(COPY.saveVideo);
    expect(root.querySelectorAll('button')).toHaveLength(2); // もういっかい and なおす only
  });
});

// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { saveVideo, type SaveEnv } from '../../src/app/saveVideo';

const NAME = 'marblerun-20261213-090507.mp4';
const video = () => new Blob(['movie'], { type: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2' });

/** A SaveEnv whose parts are recorded. */
function fakeEnv(over: Partial<SaveEnv> = {}) {
  const share = vi.fn(async (_data: ShareData) => undefined);
  const canShare = vi.fn((_data: ShareData) => true);
  const download = vi.fn((_blob: Blob, _fileName: string) => undefined);
  const env: SaveEnv = { coarsePointer: true, canShare, share, download, ...over };
  return { env, share, canShare, download };
}

const abort = (): DOMException => new DOMException('The user aborted a request.', 'AbortError');

afterEach(() => {
  delete (URL as unknown as Record<string, unknown>).createObjectURL;
  delete (URL as unknown as Record<string, unknown>).revokeObjectURL;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  document.body.replaceChildren();
});

describe('saveVideo (DES-21)', () => {
  it('[REQ-RAC-14] on a touch phone that can share files, opens the share sheet with the video', async () => {
    const { env, share, canShare, download } = fakeEnv();
    const blob = video();
    await saveVideo(blob, NAME, env);
    expect(canShare).toHaveBeenCalledTimes(1);
    expect(share).toHaveBeenCalledTimes(1);
    const data = share.mock.calls[0][0];
    expect(data.files).toHaveLength(1);
    const [file] = data.files!;
    expect(file.name).toBe(NAME);
    expect(file.type).toBe('video/mp4'); // without the codec list, which share sheets can refuse
    expect(file.size).toBe(blob.size);
    expect(await file.text()).toBe('movie');
    expect(canShare.mock.calls[0][0]).toEqual(data); // asked about exactly what is then shared
    expect(download).not.toHaveBeenCalled();
  });

  it('[REQ-RAC-14] cancelling the share sheet does nothing', async () => {
    const share = vi.fn<(data: ShareData) => Promise<void>>().mockRejectedValueOnce(abort()).mockResolvedValue(undefined);
    const { env, download } = fakeEnv({ share });
    await expect(saveVideo(video(), NAME, env)).resolves.toBeUndefined();
    expect(share).toHaveBeenCalledTimes(1);
    expect(download).not.toHaveBeenCalled();
    // the save button can be pressed again: this time the share sheet opens and nothing is downloaded
    await saveVideo(video(), NAME, env);
    expect(share).toHaveBeenCalledTimes(2);
    expect(download).not.toHaveBeenCalled();
  });

  it('[REQ-RAC-14] an AbortError counts as cancelling whatever kind of error object carries it', async () => {
    const plain = Object.assign(new Error('cancelled'), { name: 'AbortError' });
    const { env, download } = fakeEnv({ share: vi.fn(async () => Promise.reject(plain)) });
    await saveVideo(video(), NAME, env);
    expect(download).not.toHaveBeenCalled();
  });

  it('[REQ-RAC-14] a share refused because another share sheet is already open (InvalidStateError) does nothing, not a download', async () => {
    const open = new DOMException('Earlier share has not completed.', 'InvalidStateError');
    const share = vi.fn<(data: ShareData) => Promise<void>>().mockRejectedValueOnce(open).mockResolvedValue(undefined);
    const { env, download } = fakeEnv({ share });
    await expect(saveVideo(video(), NAME, env)).resolves.toBeUndefined();
    expect(share).toHaveBeenCalledTimes(1);
    expect(download).not.toHaveBeenCalled(); // the sheet that is open is the one the child will use
    // whatever kind of error object carries the name
    const plain = Object.assign(new Error('busy'), { name: 'InvalidStateError' });
    const other = fakeEnv({ share: vi.fn(async () => Promise.reject(plain)) });
    await saveVideo(video(), NAME, other.env);
    expect(other.download).not.toHaveBeenCalled();
  });

  it('[REQ-RAC-14] if sharing fails, downloads instead', async () => {
    const blob = video();
    for (const error of [new DOMException('no', 'NotAllowedError'), new TypeError('bad'), 'plain string', undefined]) {
      const { env, download } = fakeEnv({ share: vi.fn(async () => Promise.reject(error)) });
      await saveVideo(blob, NAME, env);
      expect(download).toHaveBeenCalledTimes(1);
      expect(download).toHaveBeenCalledWith(blob, NAME);
    }
  });

  it('[REQ-RAC-14] a share that throws at once, or a canShare that does, downloads instead', async () => {
    const throwingShare = fakeEnv({ share: vi.fn(() => { throw new TypeError('sync'); }) });
    await saveVideo(video(), NAME, throwingShare.env);
    expect(throwingShare.download).toHaveBeenCalledTimes(1);

    const throwingCanShare = fakeEnv({ canShare: vi.fn(() => { throw new TypeError('sync'); }) });
    await saveVideo(video(), NAME, throwingCanShare.env);
    expect(throwingCanShare.share).not.toHaveBeenCalled();
    expect(throwingCanShare.download).toHaveBeenCalledTimes(1);
  });

  it('[REQ-RAC-14] if the phone cannot share this file, downloads without trying', async () => {
    const refused = fakeEnv({ canShare: vi.fn(() => false) });
    await saveVideo(video(), NAME, refused.env);
    expect(refused.share).not.toHaveBeenCalled();
    expect(refused.download).toHaveBeenCalledTimes(1);

    const noShare = fakeEnv({ share: undefined });
    await saveVideo(video(), NAME, noShare.env);
    expect(noShare.download).toHaveBeenCalledTimes(1);

    const noCanShare = fakeEnv({ canShare: undefined });
    await saveVideo(video(), NAME, noCanShare.env);
    expect(noCanShare.share).not.toHaveBeenCalled();
    expect(noCanShare.download).toHaveBeenCalledTimes(1);
  });

  it('[REQ-RAC-14] on a PC, downloads the file under its name', async () => {
    const { env, share, canShare, download } = fakeEnv({ coarsePointer: false });
    const blob = video();
    await saveVideo(blob, NAME, env);
    expect(download).toHaveBeenCalledTimes(1);
    expect(download).toHaveBeenCalledWith(blob, NAME);
    expect(share).not.toHaveBeenCalled();
    expect(canShare).not.toHaveBeenCalled();
  });
});

describe('saveVideo with the browser defaults (DES-21)', () => {
  /** Stands in for the parts of the browser that save a file: object URLs and the click on an anchor. */
  function fakeBrowser() {
    const created: Blob[] = [];
    const revoked: string[] = [];
    // jsdom has no object URLs
    const install = (name: string, value: unknown): void => {
      Object.defineProperty(URL, name, { value, configurable: true, writable: true });
    };
    install('createObjectURL', (blob: Blob) => {
      created.push(blob);
      return `blob:fake/${created.length}`;
    });
    install('revokeObjectURL', (url: string) => void revoked.push(url));
    const clicks: Array<{ href: string; download: string; inDocument: boolean }> = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicks.push({ href: this.getAttribute('href') ?? '', download: this.download, inDocument: this.isConnected });
    });
    return { created, revoked, clicks };
  }

  it('[REQ-RAC-14] the default download clicks an <a download> with an object URL and revokes it later', async () => {
    vi.useFakeTimers();
    const { created, revoked, clicks } = fakeBrowser();
    const blob = video();
    await saveVideo(blob, NAME, { coarsePointer: false });
    expect(created).toEqual([blob]);
    expect(clicks).toEqual([{ href: 'blob:fake/1', download: NAME, inDocument: true }]);
    expect(revoked).toEqual([]); // not at once: the download has to be able to start
    vi.advanceTimersByTime(60_000);
    expect(revoked).toEqual(['blob:fake/1']);
    expect(document.querySelector('a')).toBeNull(); // the anchor is not left behind
  });

  it('[REQ-RAC-14] by default a mouse (no coarse pointer) downloads even if the browser could share', async () => {
    vi.useFakeTimers();
    const { clicks } = fakeBrowser();
    const share = vi.fn(async () => undefined);
    vi.stubGlobal('matchMedia', vi.fn((query: string) => ({ matches: query !== '(pointer: coarse)' })));
    Object.defineProperty(navigator, 'share', { value: share, configurable: true });
    Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true });
    try {
      await saveVideo(video(), NAME);
      expect(share).not.toHaveBeenCalled();
      expect(clicks).toHaveLength(1);
    } finally {
      delete (navigator as unknown as Record<string, unknown>).share;
      delete (navigator as unknown as Record<string, unknown>).canShare;
    }
  });

  it('[REQ-RAC-14] by default a touch device shares through navigator, with navigator as `this`', async () => {
    const { clicks } = fakeBrowser();
    const thisValues: unknown[] = [];
    const shared: ShareData[] = [];
    vi.stubGlobal('matchMedia', vi.fn((query: string) => ({ matches: query === '(pointer: coarse)' })));
    Object.defineProperty(navigator, 'canShare', {
      value() { thisValues.push(this); return true; },
      configurable: true,
    });
    Object.defineProperty(navigator, 'share', {
      async value(data: ShareData) { thisValues.push(this); shared.push(data); },
      configurable: true,
    });
    try {
      await saveVideo(video(), NAME);
      expect(shared).toHaveLength(1);
      expect(shared[0].files?.[0].name).toBe(NAME);
      expect(thisValues).toEqual([navigator, navigator]);
      expect(clicks).toHaveLength(0);
    } finally {
      delete (navigator as unknown as Record<string, unknown>).share;
      delete (navigator as unknown as Record<string, unknown>).canShare;
    }
  });

  it('[REQ-RAC-14] with no matchMedia and no share in the browser, it downloads', async () => {
    vi.useFakeTimers();
    const { clicks } = fakeBrowser();
    await saveVideo(video(), NAME); // jsdom has neither matchMedia nor navigator.share
    expect(clicks).toHaveLength(1);
  });
});

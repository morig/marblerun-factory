import { afterEach, describe, expect, it, vi } from 'vitest';
import { VIDEO } from '../../src/config';
import {
  canRecord,
  pickVideoType,
  RaceRecorder,
  VIDEO_TYPES,
  videoFileName,
  videoSize,
  type RecorderEnv,
} from '../../src/race/recorder';

afterEach(() => {
  vi.restoreAllMocks();
});

/** Keeps a console.warn out of the test output and lets the test look at it. */
const watchWarnings = () => vi.spyOn(console, 'warn').mockImplementation(() => undefined);

const MP4 = 'video/mp4;codecs=avc1.42E01E,mp4a.40.2';
const WEBM = 'video/webm;codecs=vp9,opus';

describe('video types and sizes (DES-21)', () => {
  it('[REQ-RAC-13] picks mp4 first, then webm, else nothing', () => {
    expect(VIDEO_TYPES).toEqual([
      'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
      'video/mp4',
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm',
    ]);
    expect(pickVideoType(() => true)).toBe(VIDEO_TYPES[0]); // everything works: the first
    expect(pickVideoType((t) => t === 'video/mp4')).toBe('video/mp4');
    expect(pickVideoType((t) => t.startsWith('video/webm'))).toBe('video/webm;codecs=vp9,opus'); // webm only: the first webm
    expect(pickVideoType((t) => t === 'video/webm')).toBe('video/webm');
    expect(pickVideoType((t) => t === 'video/webm' || t === 'video/mp4')).toBe('video/mp4'); // mp4 beats webm
    expect(pickVideoType(() => false)).toBeNull();
  });

  it('[REQ-RAC-13] the video is 720 high, keeps the screen aspect, and has an even width', () => {
    expect(VIDEO.height).toBe(720);
    expect(videoSize({ width: 852, height: 393 })).toEqual({ width: 1560, height: 720 });
    expect(videoSize({ width: 1600, height: 900 })).toEqual({ width: 1280, height: 720 });
    expect(videoSize({ width: 900, height: 900 })).toEqual({ width: 720, height: 720 });
    for (let width = 300; width < 2000; width += 7) {
      const size = videoSize({ width, height: 393 });
      expect(size.height).toBe(720);
      expect(size.width % 2).toBe(0);
      expect(Math.abs(size.width / size.height - width / 393)).toBeLessThan(1 / 720); // within one pixel of the screen's aspect
    }
  });

  it('[REQ-RAC-13] a viewport with no size still gives a usable even video size', () => {
    for (const vp of [{ width: 0, height: 0 }, { width: 100, height: 0 }, { width: Number.NaN, height: 393 }, { width: 852, height: Number.NaN }]) {
      const size = videoSize(vp);
      expect(size).toEqual({ width: 1280, height: 720 }); // 16:9, the screen's shape
    }
    expect(videoSize({ width: 1, height: 10000 }).width).toBeGreaterThanOrEqual(2);
  });

  it('[REQ-RAC-14] the file name carries the date, the time and the extension of the type', () => {
    expect(videoFileName(MP4, new Date(2026, 11, 13, 9, 5, 7))).toBe('marblerun-20261213-090507.mp4');
    expect(videoFileName('video/webm', new Date(2026, 11, 13, 9, 5, 7))).toBe('marblerun-20261213-090507.webm');
    expect(videoFileName('video/mp4', new Date(2026, 0, 2, 23, 59, 59))).toBe('marblerun-20260102-235959.mp4');
    expect(videoFileName('video/webm;codecs=vp8,opus', new Date(2027, 9, 31, 0, 0, 0))).toBe('marblerun-20271031-000000.webm');
  });
});

/** What the fakes record. They behave like the real APIs where it matters: MediaRecorder events come later, and stop() delivers the last data first. */
function setup(options: { supported?: (type: string) => boolean; withAudio?: boolean; setupFails?: 'recorder' | 'context' | 'stream'; startFails?: boolean; stopFails?: boolean; paint?: () => void } = {}) {
  const supported = options.supported ?? ((type: string) => type === MP4 || type === WEBM);
  const withAudio = options.withAudio ?? true;
  const setupFails = options.setupFails;

  const videoTrack = { kind: 'video', stop: vi.fn() };
  const audioTrack = { kind: 'audio', stop: vi.fn() };
  const canvasStream = { getVideoTracks: () => [videoTrack], getAudioTracks: () => [] };
  const audio = withAudio ? ({ getAudioTracks: () => [audioTrack], getVideoTracks: () => [] } as unknown as MediaStream) : null;

  const context = { id: 'recording context' };
  const canvas = {
    width: 0,
    height: 0,
    getContext: vi.fn(() => (setupFails === 'context' ? null : context)),
    captureStream: vi.fn(() => canvasStream),
  };
  const createStream = vi.fn((tracks: unknown[]) => {
    if (setupFails === 'stream') throw new Error('no stream');
    return { tracks };
  });

  const recorders: FakeMediaRecorder[] = [];
  class FakeMediaRecorder extends EventTarget {
    static isTypeSupported = vi.fn(supported);
    state: 'inactive' | 'recording' | 'paused' = 'inactive';
    startArgs: unknown[] = [];
    stops = 0;
    constructor(
      readonly stream: unknown,
      readonly options: { mimeType: string; videoBitsPerSecond: number },
    ) {
      super();
      if (setupFails === 'recorder') throw new Error('unsupported options');
      recorders.push(this);
    }
    start(...args: unknown[]): void {
      if (options.startFails) throw new Error('NotSupportedError');
      if (this.state !== 'inactive') throw new Error('InvalidStateError');
      this.state = 'recording';
      this.startArgs = args;
    }
    pause(): void {
      if (this.state !== 'recording') throw new Error('InvalidStateError');
      this.state = 'paused';
    }
    resume(): void {
      if (this.state !== 'paused') throw new Error('InvalidStateError');
      this.state = 'recording';
    }
    /** Like the real one: the last data and then "stop" arrive a moment later, not inside this call. */
    stop(): void {
      if (options.stopFails && this.state !== 'inactive') throw new Error('stop failed');
      if (this.state === 'inactive') throw new Error('InvalidStateError');
      this.state = 'inactive';
      this.stops++;
      queueMicrotask(() => {
        this.deliver(this.finalChunk);
        this.dispatchEvent(new Event('stop'));
      });
    }
    finalChunk: string | null = 'final';
    deliver(text: string | null): void {
      this.dispatchEvent(Object.assign(new Event('dataavailable'), { data: new Blob(text === null ? [] : [text]) }));
    }
  }

  let nextId = 1;
  const pending = new Map<number, (now: number) => void>();
  const cancelFrame = vi.fn((id: number) => void pending.delete(id));
  const env = {
    MediaRecorder: FakeMediaRecorder as unknown as RecorderEnv['MediaRecorder'],
    createCanvas: () => canvas as unknown as HTMLCanvasElement,
    createStream: createStream as unknown as RecorderEnv['createStream'],
    requestFrame: (cb: (now: number) => void) => {
      pending.set(nextId, cb);
      return nextId++;
    },
    cancelFrame,
  } satisfies RecorderEnv;

  /** Runs the one frame callback that is waiting, at time `ms`. Returns false when none is waiting. */
  const frame = (ms: number): boolean => {
    const [first] = [...pending.entries()];
    if (!first) return false;
    pending.delete(first[0]);
    first[1](ms);
    return true;
  };

  const paints: Array<{ ctx: unknown; size: { width: number; height: number } }> = [];
  const size = { width: 1560, height: 720 };
  const make = () =>
    new RaceRecorder({
      size,
      paint: (ctx, s) => {
        paints.push({ ctx, size: s });
        options.paint?.();
      },
      audio,
      env,
    });
  return { make, frame, paints, size, recorders, canvas, canvasStream, videoTrack, audioTrack, audio, createStream, pending, cancelFrame, context, env, FakeMediaRecorder };
}

/** Frames 250 ms apart, which add up exactly in floating point. */
const STEP = 250;

describe('RaceRecorder (DES-21)', () => {
  it('[REQ-RAC-13] records the canvas stream with the chosen type, 4 Mbps and a chunk every second', () => {
    const t = setup();
    const recorder = t.make();
    expect(recorder.type).toBe(MP4);
    expect(t.canvas).toMatchObject({ width: 1560, height: 720 });
    expect(t.canvas.captureStream).toHaveBeenCalledWith(30);
    expect(t.recorders).toHaveLength(1);
    expect(t.recorders[0].options).toEqual({ mimeType: MP4, videoBitsPerSecond: 4_000_000 });
    expect(t.recorders[0].state).toBe('inactive'); // nothing is recorded before start()
    expect(t.pending.size).toBe(0);
    recorder.start();
    expect(t.recorders[0].state).toBe('recording');
    expect(t.recorders[0].startArgs).toEqual([1000]);
    expect(t.pending.size).toBe(1);
    recorder.discard();
  });

  it('[REQ-RAC-13] picks the type the browser supports: webm when mp4 is not there', () => {
    const t = setup({ supported: (type) => type === 'video/webm' });
    const recorder = t.make();
    expect(recorder.type).toBe('video/webm');
    expect(t.recorders[0].options.mimeType).toBe('video/webm');
    recorder.discard();
  });

  it('[REQ-RAC-13] paints every frame and stops after stopAfter seconds of frame time, giving the recorded video', async () => {
    const warn = watchWarnings();
    const t = setup();
    const recorder = t.make();
    recorder.start();
    const fake = t.recorders[0];

    // three frames: each one paints the recording canvas's own context at the video size
    for (let i = 0; i < 3; i++) expect(t.frame(i * STEP)).toBe(true);
    expect(t.paints).toHaveLength(3);
    for (const paint of t.paints) {
      expect(paint.ctx).toBe(t.context);
      expect(paint.size).toEqual({ width: 1560, height: 720 });
    }
    fake.deliver('one'); // the periodic chunk, a second in

    recorder.stopAfter(1);
    // 0.25, 0.5, 0.75 s later: still recording, still painting
    for (let i = 3; i < 6; i++) {
      t.frame(i * STEP);
      expect(fake.state).toBe('recording');
    }
    expect(t.paints).toHaveLength(6);
    t.frame(6 * STEP); // the fourth frame since stopAfter: one second
    expect(t.paints).toHaveLength(7); // the frame that reaches the second is painted too
    expect(fake.stops).toBe(1);
    expect(fake.state).toBe('inactive');
    expect(t.frame(7 * STEP)).toBe(false); // the loop is released
    expect(t.paints).toHaveLength(7);

    const blob = await recorder.done;
    expect(blob).toBeInstanceOf(Blob);
    expect(blob!.type).toBe(MP4.toLowerCase()); // the type of a Blob is always lower case
    expect(await blob!.text()).toBe('onefinal'); // the chunks in order, including the last one that comes with stop
    expect(t.videoTrack.stop).toHaveBeenCalledTimes(1);
    expect(warn).not.toHaveBeenCalled(); // an ordinary recording says nothing
  });

  it('[REQ-RAC-13] a recording that reaches 10 minutes stops there by itself and still gives the video', async () => {
    const warn = watchWarnings();
    const t = setup();
    const recorder = t.make();
    recorder.start();
    const fake = t.recorders[0];
    fake.deliver('one');
    const frames = VIDEO.maxSeconds / (STEP / 1000); // the number of 0.25 s steps in the limit
    expect(VIDEO.maxSeconds).toBe(600);
    for (let i = 0; i < frames; i++) t.frame(i * STEP); // the first frame adds no time: these add up to just under the limit
    expect(fake.state).toBe('recording');
    expect(fake.stops).toBe(0);

    expect(t.frame(frames * STEP)).toBe(true); // this one brings the recorded time to 10 minutes
    expect(t.paints).toHaveLength(frames + 1); // painted like the last frame of stopAfter
    expect(fake.stops).toBe(1);
    expect(fake.state).toBe('inactive');
    expect(t.frame((frames + 1) * STEP)).toBe(false); // the loop is released: no more paints
    expect(t.paints).toHaveLength(frames + 1);

    const blob = await recorder.done;
    expect(blob).toBeInstanceOf(Blob);
    expect(await blob!.text()).toBe('onefinal');
    expect(t.videoTrack.stop).toHaveBeenCalledTimes(1);
    expect(t.canvas).toMatchObject({ width: 0, height: 0 });

    // the result's own stopAfter(2 s) that comes later has nothing left to stop
    recorder.stopAfter(2);
    recorder.stopAfter(0);
    expect(fake.stops).toBe(1);
    expect(await recorder.done).toBe(blob);
    expect(warn).not.toHaveBeenCalled(); // reaching the limit is not a failure
  });

  it('[REQ-RAC-13] just under 10 minutes the recording goes on', () => {
    const t = setup();
    const recorder = t.make();
    recorder.start();
    const frames = VIDEO.maxSeconds / (STEP / 1000);
    for (let i = 0; i < frames; i++) t.frame(i * STEP); // 599.75 s of frame time
    expect(t.recorders[0].state).toBe('recording');
    expect(t.recorders[0].stops).toBe(0);
    expect(t.paints).toHaveLength(frames);
    expect(t.pending.size).toBe(1); // and the next frame is already asked for
    recorder.discard();
  });

  it('[REQ-RAC-13] paused time does not count toward the 10-minute limit', async () => {
    const t = setup();
    const recorder = t.make();
    recorder.start();
    const fake = t.recorders[0];
    const frames = 500 / (STEP / 1000); // 500 s recorded
    for (let i = 0; i <= frames; i++) t.frame(i * STEP);
    expect(fake.state).toBe('recording');

    recorder.pause(); // the phone is turned upright, or the page is hidden
    expect(fake.state).toBe('paused');
    expect(t.frame(10_000_000)).toBe(false); // nothing is counted while it waits

    recorder.resume();
    let now = 3_600_000_000; // an hour later by the page clock: the first frame after resuming adds no time
    t.frame(now);
    expect(fake.state).toBe('recording');
    const left = (VIDEO.maxSeconds - 500) / (STEP / 1000); // 100 s more to go
    for (let k = 1; k < left; k++) t.frame((now += STEP));
    expect(fake.state).toBe('recording'); // 599.75 s: not yet
    expect(fake.stops).toBe(0);
    t.frame((now += STEP)); // 600 s of recorded time
    expect(fake.stops).toBe(1);
    expect(await recorder.done).toBeInstanceOf(Blob);
  });

  it('[REQ-RAC-13] the recorder does not stop before it is asked to', () => {
    const t = setup();
    const recorder = t.make();
    recorder.start();
    for (let i = 0; i < 200; i++) t.frame(i * STEP);
    expect(t.recorders[0].state).toBe('recording');
    expect(t.paints).toHaveLength(200);
    recorder.discard();
  });

  it('[REQ-RAC-13] stopAfter(0) stops at once and still gives what was recorded', async () => {
    const t = setup();
    const recorder = t.make();
    recorder.start();
    t.frame(0);
    recorder.stopAfter(0);
    expect(t.recorders[0].stops).toBe(1);
    expect(await recorder.done).toBeInstanceOf(Blob);
  });

  it('[REQ-RAC-13] paused time neither paints nor counts toward the tail', async () => {
    const t = setup();
    const recorder = t.make();
    recorder.start();
    const fake = t.recorders[0];
    t.frame(0);
    t.frame(STEP);
    recorder.stopAfter(0.5);
    t.frame(2 * STEP); // 0.25 s of the tail used

    recorder.pause();
    expect(fake.state).toBe('paused'); // the video gets no gap either
    expect(t.cancelFrame).toHaveBeenCalled();
    const painted = t.paints.length;
    expect(t.frame(10 * STEP)).toBe(false); // no frame is waiting while paused
    expect(t.frame(20 * STEP)).toBe(false);
    expect(t.paints).toHaveLength(painted);
    expect(fake.stops).toBe(0);

    recorder.resume();
    expect(fake.state).toBe('recording');
    t.frame(1_000_000); // a minute of paused time must not count: this frame adds nothing
    expect(fake.stops).toBe(0);
    expect(t.paints).toHaveLength(painted + 1);
    t.frame(1_000_000 + STEP); // 0.25 s: the tail is complete
    expect(fake.stops).toBe(1);
    expect(await recorder.done).toBeInstanceOf(Blob);
  });

  it('[REQ-RAC-13] pausing before start, twice, or after the end does no harm', async () => {
    const t = setup();
    const recorder = t.make();
    expect(() => {
      recorder.pause();
      recorder.resume();
      recorder.pause();
      recorder.pause();
      recorder.resume();
      recorder.resume();
    }).not.toThrow();
    expect(t.recorders[0].state).toBe('inactive');
    recorder.start();
    expect(t.recorders[0].state).toBe('recording');
    recorder.pause();
    recorder.pause();
    expect(t.recorders[0].state).toBe('paused');
    recorder.resume();
    recorder.resume();
    expect(t.recorders[0].state).toBe('recording');
    recorder.stopAfter(0);
    await recorder.done;
    expect(() => {
      recorder.pause();
      recorder.resume();
    }).not.toThrow();
    expect(t.pending.size).toBe(0);
  });

  it('[REQ-RAC-13] a stopAfter while paused starts counting once the picture is running again', () => {
    const t = setup();
    const recorder = t.make();
    recorder.start();
    t.frame(0);
    recorder.pause();
    recorder.stopAfter(0.25);
    expect(t.recorders[0].stops).toBe(0);
    recorder.resume();
    t.frame(5000);
    expect(t.recorders[0].stops).toBe(0);
    t.frame(5000 + STEP);
    expect(t.recorders[0].stops).toBe(1);
  });

  it('[REQ-RAC-13] the sound tracks are recorded with the picture', () => {
    const t = setup();
    const recorder = t.make();
    expect(t.createStream).toHaveBeenCalledTimes(1);
    expect(t.createStream.mock.calls[0][0]).toEqual([t.videoTrack, t.audioTrack]);
    expect(t.recorders[0].stream).toBe(t.createStream.mock.results[0].value);
    recorder.discard();

    // no sound available: the picture is still recorded
    const quiet = setup({ withAudio: false });
    const silent = quiet.make();
    expect(quiet.createStream.mock.calls[0][0]).toEqual([quiet.videoTrack]);
    silent.discard();
  });

  it('[REQ-RAC-13] finishing stops the picture track but leaves the shared sound track alone for the next recording', async () => {
    const t = setup();
    const recorder = t.make();
    recorder.start();
    recorder.stopAfter(0);
    await recorder.done;
    expect(t.videoTrack.stop).toHaveBeenCalledTimes(1);
    expect(t.audioTrack.stop).not.toHaveBeenCalled(); // a stopped track can never be used again

    const other = setup();
    const discarded = other.make();
    discarded.start();
    discarded.discard();
    expect(other.videoTrack.stop).toHaveBeenCalledTimes(1);
    expect(other.audioTrack.stop).not.toHaveBeenCalled();
  });

  it('[REQ-RAC-13] when the recording ends, the recording canvas is emptied (0 x 0) after the picture track is stopped', async () => {
    // iOS gives a big canvas's memory back slowly: like the race canvas, this one is zeroed when it is let go
    const t = setup();
    let sizeWhenStopped: unknown = null;
    t.videoTrack.stop.mockImplementation(() => void (sizeWhenStopped = { width: t.canvas.width, height: t.canvas.height }));
    const recorder = t.make();
    recorder.start();
    expect(t.canvas).toMatchObject({ width: 1560, height: 720 }); // in use while recording
    t.frame(0);
    expect(t.canvas).toMatchObject({ width: 1560, height: 720 });
    recorder.stopAfter(0);
    await recorder.done;
    expect(sizeWhenStopped).toEqual({ width: 1560, height: 720 }); // the track is stopped first
    expect(t.canvas).toMatchObject({ width: 0, height: 0 });
  });

  it('[REQ-RAC-13] a discarded, failed or never-started recording lets its canvas go too', async () => {
    const discarded = setup();
    const a = discarded.make();
    a.start();
    a.discard();
    expect(discarded.canvas).toMatchObject({ width: 0, height: 0 });

    const warn = watchWarnings();
    for (const setupFails of ['recorder', 'context', 'stream'] as const) {
      const t = setup({ setupFails });
      const recorder = t.make(); // the canvas was made before the set-up failed
      await recorder.done;
      expect(t.canvas).toMatchObject({ width: 0, height: 0 });
    }

    const startFails = setup({ startFails: true });
    const b = startFails.make();
    b.start();
    await b.done;
    expect(startFails.canvas).toMatchObject({ width: 0, height: 0 });

    const errored = setup();
    const c = errored.make();
    c.start();
    errored.recorders[0].dispatchEvent(new Event('error'));
    await c.done;
    expect(errored.canvas).toMatchObject({ width: 0, height: 0 });
    expect(warn).toHaveBeenCalled();
  });

  it('[REQ-RAC-14] discard stops recording and gives no video', async () => {
    const t = setup();
    const recorder = t.make();
    recorder.start();
    t.frame(0);
    t.recorders[0].deliver('some');
    recorder.discard();
    expect(t.recorders[0].stops).toBe(1);
    expect(t.pending.size).toBe(0); // the frame loop is released
    expect(await recorder.done).toBeNull(); // even though the recorder still hands over its last data
    await Promise.resolve(); // the late "stop" has been delivered by now
    expect(t.frame(STEP)).toBe(false);
    expect(t.paints).toHaveLength(1);
    expect(t.videoTrack.stop).toHaveBeenCalledTimes(1);
  });

  it('[REQ-RAC-14] discard before start, a second discard, or a discard after the end is harmless', async () => {
    const early = setup();
    const never = early.make();
    expect(() => never.discard()).not.toThrow();
    expect(await never.done).toBeNull();
    expect(() => never.discard()).not.toThrow();
    expect(early.recorders[0].stops).toBe(0); // it never started, so there is nothing to stop
    never.start(); // and a discarded recorder does not come back to life
    expect(early.recorders[0].state).toBe('inactive');
    expect(early.pending.size).toBe(0);

    const t = setup();
    const recorder = t.make();
    recorder.start();
    recorder.stopAfter(0);
    const blob = await recorder.done;
    expect(blob).toBeInstanceOf(Blob);
    expect(() => {
      recorder.discard();
      recorder.stopAfter(1);
      recorder.stopAfter(0);
      recorder.discard();
    }).not.toThrow();
    expect(await recorder.done).toBe(blob); // still the video that was recorded
    expect(t.recorders[0].stops).toBe(1);
    expect(t.videoTrack.stop).toHaveBeenCalledTimes(1);
  });

  it('[REQ-RAC-14] discard while the stop is still on its way gives no video', async () => {
    const t = setup();
    const recorder = t.make();
    recorder.start();
    recorder.stopAfter(0); // stop() has been called; its events have not arrived yet
    recorder.discard();
    expect(await recorder.done).toBeNull();
    expect(t.recorders[0].stops).toBe(1); // not stopped twice
  });

  it('[REQ-RAC-13] a recording with no data, or a recorder that fails, gives no video', async () => {
    const empty = setup();
    const a = empty.make();
    a.start();
    empty.recorders[0].finalChunk = null;
    a.stopAfter(0);
    expect(await a.done).toBeNull();

    const warn = watchWarnings();
    const failing = setup();
    const b = failing.make();
    b.start();
    failing.recorders[0].deliver('partial');
    failing.recorders[0].dispatchEvent(new Event('error'));
    expect(await b.done).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1); // told, see the test below
    expect(failing.pending.size).toBe(0);
    expect(failing.videoTrack.stop).toHaveBeenCalledTimes(1);
    expect(() => {
      b.stopAfter(1);
      b.pause();
      b.discard();
    }).not.toThrow();
  });

  it('[REQ-RAC-13] an error event from the recorder ends the recording with no video, and says why on the console', async () => {
    const warn = watchWarnings();
    const t = setup();
    const recorder = t.make();
    recorder.start();
    t.frame(0);
    const cause = new DOMException('encoder died', 'EncodingError');
    t.recorders[0].dispatchEvent(Object.assign(new Event('error'), { error: cause })); // like MediaRecorderErrorEvent
    expect(await recorder.done).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith('recording failed', cause); // the cause, with the same message as the other failures
    expect(t.pending.size).toBe(0);

    // an event with no error of its own: the event itself is what gets told
    const bare = setup();
    const other = bare.make();
    other.start();
    const event = new Event('error');
    bare.recorders[0].dispatchEvent(event);
    expect(await other.done).toBeNull();
    expect(warn).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenLastCalledWith('recording failed', event);
  });

  it('[REQ-RAC-13] a recorder that cannot be set up gives no video and never throws, and says why on the console', async () => {
    for (const setupFails of ['recorder', 'context', 'stream'] as const) {
      const warn = watchWarnings();
      const t = setup({ setupFails });
      let recorder!: RaceRecorder;
      expect(() => (recorder = t.make())).not.toThrow();
      expect(() => {
        recorder.start();
        recorder.pause();
        recorder.resume();
        recorder.stopAfter(1);
        recorder.discard();
      }).not.toThrow();
      expect(await recorder.done).toBeNull();
      expect(t.pending.size).toBe(0);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith('recording failed', expect.any(Error));
      if (setupFails === 'recorder') expect(t.videoTrack.stop).toHaveBeenCalledTimes(1); // the picture track made before the failure is let go
      warn.mockRestore();
    }
  });

  it('[REQ-RAC-14] a recorder that cannot start gives no video, lets the picture go, and says why on the console', async () => {
    const warn = watchWarnings();
    const t = setup({ startFails: true });
    const recorder = t.make();
    expect(() => recorder.start()).not.toThrow();
    expect(await recorder.done).toBeNull();
    expect(t.pending.size).toBe(0); // no frame loop was left running
    expect(t.videoTrack.stop).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith('recording failed', expect.any(Error));
    expect(() => {
      recorder.pause();
      recorder.stopAfter(1);
      recorder.discard();
    }).not.toThrow();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('[REQ-RAC-13] a recorder that cannot stop gives no video, ends the recording, and says why on the console', async () => {
    const warn = watchWarnings();
    const t = setup({ stopFails: true });
    const recorder = t.make();
    recorder.start();
    t.frame(0);
    expect(() => recorder.stopAfter(0)).not.toThrow();
    expect(await recorder.done).toBeNull();
    expect(t.pending.size).toBe(0);
    expect(t.videoTrack.stop).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith('recording failed', expect.any(Error));

    // the same when the tail runs out on a frame
    const late = setup({ stopFails: true });
    const other = late.make();
    other.start();
    other.stopAfter(0.25);
    late.frame(0);
    late.frame(STEP);
    expect(await other.done).toBeNull();
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it('[REQ-RAC-13] a frame that fails to paint is skipped: the recording goes on, and the console hears of it once', async () => {
    const warn = watchWarnings();
    let failing = true;
    const t = setup({
      paint: () => {
        if (failing) throw new Error('drawImage of an empty canvas');
      },
    });
    const recorder = t.make();
    recorder.start();
    for (let i = 0; i < 5; i++) expect(t.frame(i * STEP)).toBe(true); // the loop keeps asking for frames
    expect(t.paints).toHaveLength(5);
    expect(t.recorders[0].state).toBe('recording');
    expect(warn).toHaveBeenCalledTimes(1); // once, not once per frame
    expect(warn).toHaveBeenCalledWith('recording failed', expect.objectContaining({ message: 'drawImage of an empty canvas' }));

    failing = false;
    recorder.stopAfter(0.25); // the failed frames did not spoil the time count either
    t.frame(5 * STEP);
    t.frame(6 * STEP);
    expect(t.recorders[0].stops).toBe(1);
    expect(await recorder.done).toBeInstanceOf(Blob);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('[REQ-RAC-13] a recorder with nothing to record because the browser lacks it says nothing', async () => {
    const warn = watchWarnings();
    const t = setup({ supported: () => false });
    const recorder = t.make();
    recorder.start();
    expect(await recorder.done).toBeNull();
    const none = new RaceRecorder({ size: t.size, paint: () => undefined, audio: null, env: { ...t.env, MediaRecorder: undefined } });
    expect(await none.done).toBeNull();
    expect(warn).not.toHaveBeenCalled(); // an environment that cannot record is expected, not a failure
  });

  it('[REQ-RAC-13] a recorder with no usable type gives no video', async () => {
    const t = setup({ supported: () => false });
    const recorder = t.make();
    expect(recorder.type).toBe('');
    recorder.start();
    expect(await recorder.done).toBeNull();
    expect(t.pending.size).toBe(0);
  });

  it('[REQ-RAC-13] start() twice records once', () => {
    const t = setup();
    const recorder = t.make();
    recorder.start();
    recorder.start();
    expect(t.pending.size).toBe(1);
    expect(t.recorders[0].startArgs).toEqual([1000]);
    recorder.discard();
  });
});

describe('canRecord (DES-21)', () => {
  it('[REQ-RAC-12] cannot record without MediaRecorder, captureStream or a usable type', () => {
    const t = setup();
    expect(canRecord(t.env)).toBe(true);
    expect(canRecord({ ...t.env, MediaRecorder: undefined })).toBe(false);
    expect(canRecord({ ...t.env, createCanvas: () => ({}) as HTMLCanvasElement })).toBe(false); // no captureStream
    const none = setup({ supported: () => false });
    expect(canRecord(none.env)).toBe(false);
    const webmOnly = setup({ supported: (type) => type === 'video/webm' });
    expect(canRecord(webmOnly.env)).toBe(true);
  });

  it('[REQ-RAC-12] a browser that fails while checking counts as unable to record', () => {
    const t = setup();
    expect(canRecord({ ...t.env, createCanvas: () => { throw new Error('no document'); } })).toBe(false);
    class Throwing { static isTypeSupported(): boolean { throw new Error('boom'); } }
    expect(canRecord({ ...t.env, MediaRecorder: Throwing as unknown as RecorderEnv['MediaRecorder'] })).toBe(false);
  });

  it('[REQ-RAC-12] this test environment (no MediaRecorder) cannot record', () => {
    expect(canRecord()).toBe(false);
  });
});

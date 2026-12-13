// Test-only: stand-ins for MediaRecorder, MediaStream and canvas.captureStream, which jsdom does not have.
import { vi } from 'vitest';

/** A MediaRecorder as far as the app uses it: events arrive later, and stop() delivers the last data first. */
export class FakeMediaRecorder extends EventTarget {
  state: 'inactive' | 'recording' | 'paused' = 'inactive';
  /** How many times each call was made (a call that throws is not counted). */
  calls = { start: 0, pause: 0, resume: 0, stop: 0 };

  constructor(
    readonly stream: unknown,
    readonly options: { mimeType: string; videoBitsPerSecond: number },
    private readonly behaviour: { startFails: boolean },
  ) {
    super();
  }

  start(): void {
    if (this.behaviour.startFails) throw new Error('NotSupportedError');
    this.state = 'recording';
    this.calls.start++;
  }

  pause(): void {
    if (this.state !== 'recording') throw new Error('InvalidStateError');
    this.state = 'paused';
    this.calls.pause++;
  }

  resume(): void {
    if (this.state !== 'paused') throw new Error('InvalidStateError');
    this.state = 'recording';
    this.calls.resume++;
  }

  stop(): void {
    if (this.state === 'inactive') throw new Error('InvalidStateError');
    this.state = 'inactive';
    this.calls.stop++;
    queueMicrotask(() => {
      this.dispatchEvent(Object.assign(new Event('dataavailable'), { data: new Blob(['video'], { type: this.options.mimeType }) }));
      this.dispatchEvent(new Event('stop'));
    });
  }
}

export interface RecordingStubs {
  /** Every MediaRecorder the app made, in order. */
  recorders: FakeMediaRecorder[];
}

/**
 * Makes this page able to record: a global MediaRecorder (every type supported), MediaStream, and captureStream on canvases.
 * Undo with vi.unstubAllGlobals() and unstubRecording().
 */
export function stubRecording(options: { startFails?: boolean } = {}): RecordingStubs {
  const recorders: FakeMediaRecorder[] = [];
  class Recorder extends FakeMediaRecorder {
    static isTypeSupported = (): boolean => true;
    constructor(stream: unknown, opts: { mimeType: string; videoBitsPerSecond: number }) {
      super(stream, opts, { startFails: options.startFails ?? false });
      recorders.push(this);
    }
  }
  vi.stubGlobal('MediaRecorder', Recorder);
  vi.stubGlobal('MediaStream', class { constructor(readonly tracks: unknown[]) {} });
  Object.defineProperty(HTMLCanvasElement.prototype, 'captureStream', {
    configurable: true,
    writable: true,
    value: () => ({ getVideoTracks: () => [{ stop: () => undefined }], getAudioTracks: () => [] }),
  });
  return { recorders };
}

/** Takes captureStream off canvases again (a global stub is undone by vi.unstubAllGlobals). */
export function unstubRecording(): void {
  delete (HTMLCanvasElement.prototype as { captureStream?: unknown }).captureStream;
}

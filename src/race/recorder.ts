import { SCREEN_H, SCREEN_W, VIDEO, VIDEO_TYPES } from '../config';
import type { Viewport } from '../render/view';

export { VIDEO_TYPES };

/** 動画の大きさ（px）。 */
export interface VideoSize {
  width: number;
  height: number;
}

/** RaceRecorder と canRecord が頼る、ブラウザの機能（テストで差し替える入口）。既定はブラウザの本物。 */
export interface RecorderEnv {
  /** 記録の本体のクラス。ない環境では undefined。 */
  MediaRecorder: typeof MediaRecorder | undefined;
  createCanvas(): HTMLCanvasElement;
  createStream(tracks: MediaStreamTrack[]): MediaStream;
  requestFrame(cb: (now: number) => void): number;
  cancelFrame(id: number): void;
}

/** 読み込みの時ではなく使うときに、グローバルを見る（テストが差し替えられる）。 */
function browserEnv(): RecorderEnv {
  return {
    MediaRecorder: typeof MediaRecorder === 'undefined' ? undefined : MediaRecorder,
    createCanvas: () => document.createElement('canvas'),
    createStream: (tracks) => new MediaStream(tracks),
    requestFrame: (cb) => requestAnimationFrame(cb),
    cancelFrame: (id) => cancelAnimationFrame(id),
  };
}

/** isTypeSupported が投げる環境でも、使えない形式として扱う。 */
function supporter(Recorder: NonNullable<RecorderEnv['MediaRecorder']>): (type: string) => boolean {
  return (type) => {
    try {
      return Recorder.isTypeSupported(type);
    } catch {
      return false;
    }
  };
}

/** 思いがけない失敗の知らせ（ほかの画面と同じ console.warn）。記録はそこで諦めるか、その 1 フレームを飛ばすだけで、アプリは止めない。 */
function warnFailure(error: unknown): void {
  console.warn('recording failed', error);
}

/** VIDEO_TYPES の中で、最初に使えるもの（mp4 が先、なければ webm）。どれも使えなければ null。 */
export function pickVideoType(isTypeSupported: (type: string) => boolean): string | null {
  return VIDEO_TYPES.find((type) => isTypeSupported(type)) ?? null;
}

/** 動画の大きさ: 高さは VIDEO.height、横は画面の縦横比（偶数。エンコーダが奇数を嫌う）。画面の大きさが使えないときは 16:9。 */
export function videoSize(viewport: Viewport): VideoSize {
  const { width, height } = viewport;
  const usable = Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0;
  const aspect = usable ? width / height : SCREEN_W / SCREEN_H;
  return { width: Math.max(2, Math.round((VIDEO.height * aspect) / 2) * 2), height: VIDEO.height };
}

/** 動画のファイル名 `marblerun-YYYYMMDD-HHMMSS.mp4`（形式が webm なら .webm）。時刻は端末の現地時刻。 */
export function videoFileName(type: string, now: Date): string {
  const two = (n: number): string => String(n).padStart(2, '0');
  const date = `${String(now.getFullYear()).padStart(4, '0')}${two(now.getMonth() + 1)}${two(now.getDate())}`;
  const time = `${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`;
  const extension = type.split(';')[0].trim() === 'video/mp4' ? 'mp4' : 'webm';
  return `marblerun-${date}-${time}.${extension}`;
}

/** この端末で動画を記録できるか: MediaRecorder と canvas の captureStream があり、候補の形式のどれかが使える。調べて失敗したら false。 */
export function canRecord(env: Partial<RecorderEnv> = {}): boolean {
  try {
    const { MediaRecorder: Recorder, createCanvas } = { ...browserEnv(), ...env };
    if (!Recorder || typeof Recorder.isTypeSupported !== 'function') return false;
    if (typeof createCanvas().captureStream !== 'function') return false;
    return pickVideoType(supporter(Recorder)) !== null;
  } catch {
    return false;
  }
}

export interface RaceRecorderOptions {
  /** 動画の大きさ（videoSize）。 */
  size: VideoSize;
  /** 記録用の canvas に、毎フレームの絵を描く（止めている間は呼ばない）。 */
  paint(ctx: CanvasRenderingContext2D, size: VideoSize): void;
  /** 動画に入れる音（SoundPlayer.recordingStream()）。なければ音なし。この音の track は止めない（次の記録でも使う）。 */
  audio: MediaStream | null;
  env?: Partial<RecorderEnv>;
}

/**
 * レースの動画の記録（DES-21, REQ-RAC-13）。記録用の canvas（size）を持ち、start() から毎フレーム paint を呼んで描き、
 * その canvas の captureStream と音を MediaRecorder で記録する。
 * 記録できる形式がない・作れなかったときも投げず、done は null で解決する（start() などは何もしない）。
 * 記録は VIDEO.maxSeconds（10 分）で自分から止まる（止めていない間のフレームの時間で数える。動画はそこまで。done はその動画で解決する）。
 * 終わる（止まる・捨てる・記録の失敗）と、フレームの繰り返しを止め、記録用の canvas の track を止めて、その canvas を 0 × 0 にする。
 */
export class RaceRecorder {
  /** 記録する形式（VIDEO_TYPES のどれか）。使える形式がないときは空。 */
  readonly type: string;
  /** 記録した動画。捨てた・失敗した・データがなかったときは null。 */
  readonly done: Promise<Blob | null>;
  private resolveDone: (blob: Blob | null) => void = () => undefined;
  private readonly env: RecorderEnv;
  private readonly size: VideoSize;
  private readonly paint: RaceRecorderOptions['paint'];
  private recorder: MediaRecorder | null = null;
  /** 記録用の canvas。終わるときに大きさを 0 にして手放す（iOS は大きな canvas のメモリをすぐには返さない）。 */
  private canvas: HTMLCanvasElement | null = null;
  private context: CanvasRenderingContext2D | null = null;
  private videoTracks: MediaStreamTrack[] = [];
  private readonly chunks: Blob[] = [];
  private started = false;
  private paused = false;
  /** stop() を呼んだ。記録の終わり（stop のイベント）を待っている。 */
  private stopping = false;
  private finished = false;
  /** paint の失敗をもう知らせた。 */
  private paintWarned = false;
  private frameId: number | null = null;
  /** 前のフレームの時刻（ms）。止めたあと・始めた直後は null（最初のフレームは時間が進んだことにしない）。 */
  private lastNow: number | null = null;
  /** stopAfter の残り（秒）。止めていないフレームの時間だけ減る。 */
  private tailLeft: number | null = null;
  /** 記録した長さ（秒）。止めていないフレームの時間だけ増える。VIDEO.maxSeconds に達したら記録を止める。 */
  private recordedSeconds = 0;

  constructor(opts: RaceRecorderOptions) {
    this.env = { ...browserEnv(), ...opts.env };
    this.size = opts.size;
    this.paint = opts.paint;
    this.done = new Promise((resolve) => (this.resolveDone = resolve));
    const Recorder = this.env.MediaRecorder;
    this.type = (Recorder && pickVideoType(supporter(Recorder))) || '';
    if (!Recorder || this.type === '') {
      this.finish(null);
      return;
    }
    try {
      this.setUp(Recorder, opts.audio);
    } catch (e) {
      warnFailure(e);
      this.finish(null);
    }
  }

  private setUp(Recorder: NonNullable<RecorderEnv['MediaRecorder']>, audio: MediaStream | null): void {
    const canvas = this.env.createCanvas();
    this.canvas = canvas; // 以降のどこで失敗しても、finish() が手放す
    canvas.width = this.size.width;
    canvas.height = this.size.height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('2D canvas is not available');
    this.context = context;
    const picture = canvas.captureStream(VIDEO.fps);
    this.videoTracks = picture.getVideoTracks();
    const stream = this.env.createStream([...this.videoTracks, ...(audio?.getAudioTracks() ?? [])]);
    const recorder = new Recorder(stream, { mimeType: this.type, videoBitsPerSecond: VIDEO.bitsPerSecond });
    // 止めたあとの最後のデータは、stop より前の dataavailable で届く
    recorder.addEventListener('dataavailable', (event) => {
      const data = (event as BlobEvent).data;
      if (!this.finished && data && data.size > 0) this.chunks.push(data);
    });
    recorder.addEventListener('stop', () => this.finish(this.chunks.length > 0 ? new Blob(this.chunks, { type: this.type }) : null));
    recorder.addEventListener('error', (event) => {
      // 本物の error イベントは、原因を error に持つ
      warnFailure((event as Event & { error?: unknown }).error ?? event);
      this.discard();
    });
    this.recorder = recorder;
  }

  /** 記録を始め、毎フレームの描画を始める。 */
  start(): void {
    if (this.started || this.finished || this.recorder === null) return;
    this.started = true;
    try {
      this.recorder.start(VIDEO.timesliceMs);
    } catch (e) {
      warnFailure(e);
      this.discard();
      return;
    }
    this.scheduleFrame();
  }

  /** 絵も描かず、時間も数えず、記録も止める（動画に空白ができない）。 */
  pause(): void {
    if (!this.started || this.finished || this.stopping || this.paused) return;
    this.paused = true;
    this.cancelFrame();
    try {
      if (this.recorder?.state === 'recording') this.recorder.pause();
    } catch {
      // 止められなくても、絵を描かないだけで続ける
    }
  }

  resume(): void {
    if (!this.started || this.finished || this.stopping || !this.paused) return;
    this.paused = false;
    this.lastNow = null;
    try {
      if (this.recorder?.state === 'paused') this.recorder.resume();
    } catch {
      // 続けられなくても、絵は描く
    }
    this.scheduleFrame();
  }

  /** 止めていない間のフレームの時間で seconds 秒たったら、記録を止める。0 以下ならすぐ止める。止まったあと（上限で止まったあとも）は何もしない。 */
  stopAfter(seconds: number): void {
    if (this.finished || this.stopping) return;
    if (!(seconds > 0)) {
      this.stopRecording();
      return;
    }
    this.tailLeft = seconds;
  }

  /** 記録を止めて捨てる。done は null になる。始める前・止まったあとに呼んでも何も起きない。 */
  discard(): void {
    if (this.finished) return;
    this.stopRecorder();
    this.finish(null);
  }

  private scheduleFrame(): void {
    this.frameId = this.env.requestFrame((now) => this.onFrame(now));
  }

  private cancelFrame(): void {
    if (this.frameId === null) return;
    this.env.cancelFrame(this.frameId);
    this.frameId = null;
  }

  private onFrame(now: number): void {
    this.frameId = null;
    if (this.finished || this.stopping || this.paused) return;
    const seconds = this.lastNow === null ? 0 : Math.max(0, (now - this.lastNow) / 1000);
    this.lastNow = now;
    this.recordedSeconds += seconds;
    try {
      if (this.context) this.paint(this.context, this.size);
    } catch (e) {
      // 1 フレームの描き損ないで、記録もレースも止めない。毎フレーム出さないよう、知らせるのは最初の 1 回だけ
      if (!this.paintWarned) warnFailure(e);
      this.paintWarned = true;
    }
    if (this.recordedSeconds >= VIDEO.maxSeconds) {
      this.stopRecording(); // 長さの上限: stopAfter を待たずにここで止める（動画は残る。レースはそのまま続く）
      return;
    }
    if (this.tailLeft !== null) {
      this.tailLeft -= seconds;
      if (this.tailLeft <= 0) {
        this.stopRecording();
        return;
      }
    }
    this.scheduleFrame();
  }

  /** 記録を止める。最後のデータと stop のイベントはあとから届き、その stop で done が解決する。 */
  private stopRecording(): void {
    this.stopping = true;
    this.cancelFrame();
    if (this.recorder?.state === 'inactive') {
      this.finish(null); // 始めていない（止めるものがない）
      return;
    }
    try {
      this.recorder?.stop();
    } catch (e) {
      warnFailure(e);
      this.finish(null);
    }
  }

  private stopRecorder(): void {
    try {
      if (this.recorder && this.recorder.state !== 'inactive') this.recorder.stop();
    } catch {
      // すでに止まっている
    }
  }

  private finish(blob: Blob | null): void {
    if (this.finished) return;
    this.finished = true;
    this.cancelFrame();
    for (const track of this.videoTracks) {
      try {
        track.stop();
      } catch {
        // 止まっているものは止めなくてよい
      }
    }
    this.videoTracks = [];
    if (this.canvas) {
      this.canvas.width = 0;
      this.canvas.height = 0;
    }
    this.canvas = null;
    this.context = null;
    this.chunks.length = 0;
    this.resolveDone(blob);
  }
}

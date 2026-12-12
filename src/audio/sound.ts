import {
  HIT_MAX_PER_SECOND,
  HIT_MIN_INTERVAL_MS,
  HIT_SOUND_MS,
  HIT_VOLUME_MAX,
  HIT_VOLUME_MIN,
  HIT_VOLUME_PER_SPEED,
  SOUND,
} from '../config';

/** RateLimiter の「全体」の窓（ms）。毎秒の上限はこの幅で数える。 */
const WINDOW_MS = 1000;

/** コツン音の音量（DES-16, REQ-RAC-10）。速さに比例して HIT_VOLUME_MIN〜HIT_VOLUME_MAX。負・NaN・無限大の速さは一番小さい音。 */
export function hitVolume(speed: number): number {
  if (!Number.isFinite(speed) || speed < 0) return HIT_VOLUME_MIN;
  return Math.min(HIT_VOLUME_MAX, Math.max(HIT_VOLUME_MIN, HIT_VOLUME_MIN + speed * HIT_VOLUME_PER_SPEED));
}

/**
 * 鳴らしすぎ防止（DES-16）。同じ key は minIntervalMs 以上あけ（ちょうどでも許す）、全体では直近 1 秒に許した回数が
 * maxPerSecond 未満のときだけ許す。断った呼び出しは何も数えない。
 */
export class RateLimiter {
  private readonly lastAllowed = new Map<number, number>();
  /** 許した時刻（古い順）。1 秒より古いものは捨てる。 */
  private readonly window: number[] = [];

  constructor(
    private readonly minIntervalMs: number,
    private readonly maxPerSecond: number,
  ) {}

  allow(key: number, nowMs: number): boolean {
    while (this.window.length > 0 && nowMs - this.window[0] >= WINDOW_MS) this.window.shift();
    const last = this.lastAllowed.get(key);
    if (last !== undefined && nowMs - last < this.minIntervalMs) return false;
    if (this.window.length >= this.maxPerSecond) return false;
    this.lastAllowed.set(key, nowMs);
    this.window.push(nowMs);
    return true;
  }
}

/** SoundPlayer が AudioContext を作る関数。作れない環境では null。 */
export type AudioContextFactory = () => AudioContext | null;

/** 標準の AudioContext、なければ古い iOS の webkitAudioContext。どちらもなければ（jsdom など）null。 */
function defaultFactory(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const legacy = window as unknown as { webkitAudioContext?: typeof AudioContext };
  const Context = window.AudioContext ?? legacy.webkitAudioContext;
  return Context ? new Context() : null;
}

interface Tone {
  wave: OscillatorType;
  hz: number;
  /** 指定すると、hz からこの周波数まで指数で下げる（コツン音の「コ→ツ」）。 */
  endHz?: number;
  /** 鳴らし始める AudioContext の時刻（s）。 */
  at: number;
  /** 鳴らす長さ（s）。この間に音量が指数で消える。 */
  length: number;
  volume: number;
}

/**
 * 音（DES-16, REQ-RAC-10）。Web Audio で合成する（音声ファイルなし）。
 * iOS は指でタップしたあとでないと鳴らないので、unlock() を「はしらせる」「もういっかい」のタップの中で呼ぶ。
 * AudioContext がない環境、unlock() 前、running でない間は、どのメソッドも何もしない（あとから鳴らし直さない）。投げない。
 */
export class SoundPlayer {
  private readonly makeContext: AudioContextFactory;
  private readonly limiter = new RateLimiter(HIT_MIN_INTERVAL_MS, HIT_MAX_PER_SECOND);
  private context: AudioContext | null = null;

  constructor(makeContext: AudioContextFactory = defaultFactory) {
    this.makeContext = makeContext;
  }

  /** ユーザーのタップの中で呼ぶ。AudioContext を初回に作り、止まっていれば動かす。 */
  unlock(): void {
    try {
      this.context ??= this.makeContext();
      // 断られても（自動再生の制限など）画面には何も出さない。次のタップでまた試す
      this.context?.resume().catch(() => undefined);
    } catch {
      // 作れない・動かせない環境: 音なしで続ける
    }
  }

  /** マーブルが部品に当たった音。速いほど大きい。 */
  hit(marble: number, speed: number): void {
    const ctx = this.running();
    if (ctx === null || !this.limiter.allow(marble, performance.now())) return;
    this.play(ctx, {
      wave: SOUND.hit.wave,
      hz: SOUND.hit.hz,
      endHz: SOUND.hit.endHz,
      at: ctx.currentTime,
      length: HIT_SOUND_MS / 1000,
      volume: hitVolume(speed),
    });
  }

  /** 2 位以降のゴールの、短い 2 音。 */
  chime(): void {
    const ctx = this.running();
    if (ctx === null) return;
    const { wave, hz, stepS, noteS, volume } = SOUND.chime;
    hz.forEach((note, i) => this.play(ctx, { wave, hz: note, at: ctx.currentTime + i * stepS, length: noteS, volume }));
  }

  /** 最初のゴールのファンファーレ: ド・ミ・ソ・ド（最後の音を長く）。 */
  fanfare(): void {
    const ctx = this.running();
    if (ctx === null) return;
    const { wave, hz, stepS, noteS, lastNoteS, volume } = SOUND.fanfare;
    hz.forEach((note, i) =>
      this.play(ctx, {
        wave,
        hz: note,
        at: ctx.currentTime + i * stepS,
        length: i === hz.length - 1 ? lastNoteS : noteS,
        volume,
      }),
    );
  }

  /** 鳴らせる状態（作ってあって running）の AudioContext。そうでなければ null。 */
  private running(): AudioContext | null {
    return this.context !== null && this.context.state === 'running' ? this.context : null;
  }

  /** 発振器 1 つ: 速く立ち上がり、指数で消える。鳴らせなくても呼び出し側には投げない。 */
  private play(ctx: AudioContext, tone: Tone): void {
    try {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const end = tone.at + tone.length;
      osc.type = tone.wave;
      osc.frequency.setValueAtTime(tone.hz, tone.at);
      if (tone.endHz !== undefined) osc.frequency.exponentialRampToValueAtTime(tone.endHz, end);
      gain.gain.setValueAtTime(0, tone.at);
      gain.gain.linearRampToValueAtTime(tone.volume, tone.at + SOUND.attackS);
      gain.gain.exponentialRampToValueAtTime(SOUND.silence, end);
      osc.connect(gain).connect(ctx.destination);
      osc.start(tone.at);
      osc.stop(end + SOUND.stopPadS);
    } catch {
      // 音が鳴らないだけで、レースは止めない
    }
  }
}

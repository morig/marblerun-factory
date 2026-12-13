import {
  CHIME_MIN_GAP_MS,
  HIT_BURST_MAX,
  HIT_BURST_WINDOW_MS,
  HIT_JITTER_MS,
  HIT_MAX_PER_SECOND,
  HIT_MIN_INTERVAL_MS,
  HIT_SOUND_MS,
  HIT_VOLUME_MAX,
  HIT_VOLUME_MIN,
  HIT_VOLUME_PER_SPEED,
  SOUND,
  SOUND_MASTER_GAIN,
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

/** 0 以上 1 未満の乱数。コツン音の開始のずらしに使う。テストでは決まった値を返すものに差し替える。 */
export type RandomSource = () => number;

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
 *
 * 音がたまって割れないように、出力は 音ごとのゲイン → マスターゲイン → コンプレッサ → 出力 の 1 本にし、
 * コツン音は同時に鳴る数を絞って開始を少しずらし、チャイムはファンファーレの間や続けざまには鳴らさない。
 * 動画に録る音（recordingStream()）は、コンプレッサの出力を MediaStreamAudioDestinationNode にももう 1 本つないで分けてとる
 * （スピーカーへの出力はそのまま。録っている間も音の大きさは変わらない）。
 */
export class SoundPlayer {
  private readonly makeContext: AudioContextFactory;
  private readonly random: RandomSource;
  private readonly limiter = new RateLimiter(HIT_MIN_INTERVAL_MS, HIT_MAX_PER_SECOND);
  private context: AudioContext | null = null;
  /** 全部の音の出口（マスターゲイン）。作れていなければ音は出さない。 */
  private master: GainNode | null = null;
  /** マスターゲインの先のコンプレッサ。動画に録る音は、ここから分けてとる。 */
  private compressor: DynamicsCompressorNode | null = null;
  /** 動画に録る音の出口。recordingStream() が初めて呼ばれたときに作る。 */
  private recording: MediaStreamAudioDestinationNode | null = null;
  /** 鳴らすことにしたコツン音の開始時刻（AudioContext の秒）。同時に鳴る数を数える。 */
  private hitStarts: number[] = [];
  /** ファンファーレが鳴り終わる AudioContext の時刻（s）。まだ鳴らしていなければ -Infinity。 */
  private fanfareEnd = -Infinity;
  /** 最後に鳴らしたチャイムの AudioContext の時刻（s）。 */
  private lastChimeAt = -Infinity;

  constructor(makeContext: AudioContextFactory = defaultFactory, random: RandomSource = Math.random) {
    this.makeContext = makeContext;
    this.random = random;
  }

  /** ユーザーのタップの中で呼ぶ。AudioContext と出力の経路を初回に作り、止まっていれば動かす。 */
  unlock(): void {
    try {
      this.context ??= this.makeContext();
      if (this.context !== null) this.master ??= this.buildOutput(this.context);
      // 断られても（自動再生の制限など）画面には何も出さない。次のタップでまた試す
      this.context?.resume().catch(() => undefined);
    } catch {
      // 作れない・動かせない環境: 音なしで続ける
    }
  }

  /** マスターゲイン → コンプレッサ → 出力。音はすべてマスターゲインにつなぐ（出力へ直接はつながない）。 */
  private buildOutput(ctx: AudioContext): GainNode {
    const master = ctx.createGain();
    master.gain.value = SOUND_MASTER_GAIN;
    const compressor = ctx.createDynamicsCompressor();
    master.connect(compressor);
    compressor.connect(ctx.destination);
    this.compressor = compressor;
    return master;
  }

  /**
   * 動画に録るための音の流れ（DES-16, REQ-RAC-13）。コンプレッサの出力を MediaStreamAudioDestinationNode にもつなぎ、その stream を返す。
   * 初回に作り、以後は同じもの（止めた音の track は使い回せないので、呼び出し側は stream の track を止めないこと）。
   * unlock() の前、出力の経路が作れなかったとき、createMediaStreamDestination のない環境では null（動画は音なしで記録する）。投げない。
   */
  recordingStream(): MediaStream | null {
    try {
      if (this.recording === null) {
        const ctx = this.context;
        const compressor = this.compressor;
        if (ctx === null || compressor === null || typeof ctx.createMediaStreamDestination !== 'function') return null;
        const destination = ctx.createMediaStreamDestination();
        compressor.connect(destination);
        this.recording = destination;
      }
      return this.recording.stream;
    } catch {
      return null;
    }
  }

  /**
   * マーブルが部品に当たった音。速いほど大きい。開始は今から 0〜HIT_JITTER_MS だけずらす。
   * 開始が HIT_BURST_WINDOW_MS 以内の音は HIT_BURST_MAX 個まで。断った音は、間隔の制限にも数えない。
   */
  hit(marble: number, speed: number): void {
    const ctx = this.running();
    if (ctx === null) return;
    const at = ctx.currentTime + (this.random() * HIT_JITTER_MS) / 1000;
    if (this.isBurst(ctx.currentTime, at) || !this.limiter.allow(marble, performance.now())) return;
    this.hitStarts.push(at);
    this.play(ctx, {
      wave: SOUND.hit.wave,
      hz: SOUND.hit.hz,
      endHz: SOUND.hit.endHz,
      at,
      length: HIT_SOUND_MS / 1000,
      volume: hitVolume(speed),
    });
  }

  /** 開始 at の音を足すと、HIT_BURST_WINDOW_MS 以内に HIT_BURST_MAX + 1 個が入ってしまうか。now より前に始まった古い音は忘れる。 */
  private isBurst(now: number, at: number): boolean {
    const windowS = HIT_BURST_WINDOW_MS / 1000;
    this.hitStarts = this.hitStarts.filter((start) => start >= now - windowS);
    const starts = [...this.hitStarts, at].sort((a, b) => a - b);
    for (let i = 0; i + HIT_BURST_MAX < starts.length; i++) {
      if (starts[i + HIT_BURST_MAX] - starts[i] <= windowS) return true;
    }
    return false;
  }

  /** 2 位以降のゴールの、短い 2 音。ファンファーレの間と、前のチャイムから CHIME_MIN_GAP_MS 以内は鳴らさない。 */
  chime(): void {
    const ctx = this.running();
    if (ctx === null) return;
    const now = ctx.currentTime;
    if (now < this.fanfareEnd || now - this.lastChimeAt < CHIME_MIN_GAP_MS / 1000) return;
    this.lastChimeAt = now;
    const { wave, hz, stepS, noteS, volume } = SOUND.chime;
    hz.forEach((note, i) => this.play(ctx, { wave, hz: note, at: now + i * stepS, length: noteS, volume }));
  }

  /** 最初のゴールのファンファーレ: ド・ミ・ソ・ド（最後の音を長く）。鳴り終わるまで、チャイムは鳴らさない。 */
  fanfare(): void {
    const ctx = this.running();
    if (ctx === null) return;
    const { wave, hz, stepS, noteS, lastNoteS, volume } = SOUND.fanfare;
    this.fanfareEnd = ctx.currentTime + (hz.length - 1) * stepS + lastNoteS;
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

  /** 鳴らせる状態（出力の経路まで作ってあって running）の AudioContext。そうでなければ null。 */
  private running(): AudioContext | null {
    return this.context !== null && this.master !== null && this.context.state === 'running' ? this.context : null;
  }

  /** 発振器 1 つ: 速く立ち上がり、指数で消える。鳴らせなくても呼び出し側には投げない。 */
  private play(ctx: AudioContext, tone: Tone): void {
    const master = this.master;
    if (master === null) return;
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
      osc.connect(gain).connect(master);
      osc.start(tone.at);
      osc.stop(end + SOUND.stopPadS);
    } catch {
      // 音が鳴らないだけで、レースは止めない
    }
  }
}

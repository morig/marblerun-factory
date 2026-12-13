import { FIXED_DT, MARBLE_COLORS, MAX_FRAME_DT, RACE_ZOOM, RECORD_TAIL_SECONDS, RESULT_DELAY_SECONDS, START_POS, VIDEO } from '../config';
import { GestureRecognizer, type GestureIntent, type PointerSample } from '../editor/gestures';
import { isFree } from '../model/course';
import type { Course, Vec2 } from '../model/types';
import { RaceCamera } from '../race/camera';
import { countdownFrame, countdownSeconds } from '../race/countdown';
import { interpolateMarbles, stepsForFrame, TrailBuffer } from '../race/loop';
import { canRecord, RaceRecorder, videoFileName, videoSize, type VideoSize } from '../race/recorder';
import { Renderer, type MarbleDraw } from '../render/renderer';
import { drawVideoFrame } from '../render/videoFrame';
import { clampView, explorableBounds, type CameraView, type Viewport } from '../render/view';
import { mulberry32 } from '../sim/rng';
import { RaceSim, type MarbleView, type RaceEvent, type RaceResultEntry } from '../sim/raceSim';
import { loadRecordVideo } from '../storage/prefs';
import { COPY } from './copy';
import { setDebug } from './debug';
import { showResult, type ResultVideo } from './resultOverlay';
import type { AppContext, Router, Screen } from './router';
import { saveVideo } from './saveVideo';

/** レースの canvas の形（縦横比）が、動画（size）の形とほぼ同じか。違う形（縦向きのまま・大きさを変える途中）の絵は動画に写さない。 */
function sameShape(source: { width: number; height: number }, size: VideoSize): boolean {
  return Math.abs(source.width / source.height / (size.width / size.height) - 1) <= VIDEO.aspectTolerance;
}

/**
 * レース画面（DES-12, DES-14）。コースを読み込んだら RaceSim を作り、requestAnimationFrame ごとに固定ステップで進めて、
 * 直前と今の状態の間を補間して描く。画面は全面の canvas に、左上の「おわり」と、上辺のゴールした順の丸。
 * 全員がゴール・失格になって RESULT_DELAY_SECONDS たつか「おわり」で結果を出す。レースはコースを書き換えない（REQ-RAC-09）。
 * 縦向き（「よこに してね」の全面表示）の間はフレームを予約せず、物理・結果の待ち時間・音がいっしょに止まる。横に戻ると時間を飛ばさずに続ける。
 * 「どうが」が ON で記録できる端末なら、最初に 3, 2, 1 を数え（物理もカメラも動かさない）、その間から結果の 2 秒後まで動画に記録する（DES-14, DES-21）。
 * canvas への指はカメラを動かすだけで、部品には何もしない（REQ-GEN-01）。
 */
export function createRaceScreen(ctx: AppContext, router: Router, courseId: string): Screen {
  let el: HTMLElement | null = null;
  let canvas: HTMLCanvasElement | null = null;
  let endButton: HTMLButtonElement | null = null;
  let dots: HTMLElement | null = null;

  // コースを読み込んだあとに決まるもの
  let course: Course | null = null;
  let renderer: Renderer | null = null;
  let bounds = { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  let startAt: Vec2 = START_POS;
  let goalAt: Vec2 = START_POS;
  let freeIds: string[] = [];

  // レースごとに作り直すもの
  let sim: RaceSim | null = null;
  let prev: MarbleView[] = [];
  let curr: MarbleView[] = [];
  let drawn: MarbleDraw[] = [];
  let trails = new TrailBuffer();
  let acc = 0;
  let lastTime: number | null = null;
  /** isOver になってからの経過（フレームの時間）。まだなら null。 */
  let overElapsed: number | null = null;
  /** countdown: 動画に記録するレースの最初の 3, 2, 1（物理は止まっている）。running: 走っている。done: 結果が出ている。 */
  let phase: 'countdown' | 'running' | 'done' = 'running';
  /** カウントダウンを始めてからの経過（フレームの時間）。 */
  let countdownElapsed = 0;
  /** このレースで最初のゴールの音（ファンファーレ）をもう鳴らしたか。2 位以降はチャイム（DES-16）。 */
  let fanfared = false;
  let closeResult: (() => void) | null = null;

  // 動画の記録（このレースを記録しているときだけ）
  let recorder: RaceRecorder | null = null;
  /** ゴールした順のマーブルの色（動画の上辺の丸）。 */
  let finishedColors: string[] = [];
  /** 結果が出たら、その行（動画に結果を重ねる）。まだなら null。 */
  let resultEntries: RaceResultEntry[] | null = null;

  // 画面の大きさ。カメラは画面の大きさが決まってから作る（RaceCamera は大きさを後から変えられない）
  let vp: Viewport | null = null;
  let camera: RaceCamera | null = null;

  let frame: number | null = null;
  /** 縦向きかどうか（「よこに してね」の全面表示の間）を、そのつど読む。load() が決める。 */
  let orientation: MediaQueryList | null = null;
  let disposed = false;
  const cleanups: Array<() => void> = [];

  // ---- レース ----

  /**
   * 新しい種で RaceSim を作る（前のものは捨てる）。丸・残像・補間の状態も最初から。
   * 「どうが」が ON で記録できる端末なら、カウントダウンから始める（記録はその最初のフレームで始まる）。
   */
  function startRace(): void {
    if (course === null) return;
    discardRecording();
    sim?.dispose();
    sim = new RaceSim(course, { rng: mulberry32(Date.now()) });
    prev = curr = sim.marbles();
    drawn = interpolateMarbles(prev, curr, 1);
    trails = new TrailBuffer();
    acc = 0;
    lastTime = null;
    overElapsed = null;
    phase = loadRecordVideo() && canRecord() ? 'countdown' : 'running';
    countdownElapsed = 0;
    fanfared = false;
    finishedColors = [];
    resultEntries = null;
    dots?.replaceChildren();
    setDebug('race', sim);
  }

  function startView(viewport: Viewport): CameraView {
    return clampView({ cx: startAt.x, cy: startAt.y, zoom: RACE_ZOOM[1] }, viewport, bounds, RACE_ZOOM);
  }

  /** 画面の大きさが決まった・変わった。カメラは大きさごと作り直し、今の表示を引き継ぐ。 */
  function resize(width: number, height: number): void {
    if (renderer === null || width <= 0 || height <= 0) return; // 隠れている: 描くものがない
    const next: Viewport = { width, height };
    renderer.resize(next, window.devicePixelRatio || 1);
    camera = new RaceCamera(next, bounds, camera ? camera.view : startView(next));
    vp = next;
    setDebug('raceCamera', camera);
    draw(); // 解像度を変えると canvas は消える
    schedule();
  }

  const inPortrait = (): boolean => orientation?.matches ?? false;

  /** 縦向きの間はフレームを予約しない。物理・結果の待ち時間・音はフレームで動くので、いっしょに止まる。 */
  function schedule(): void {
    if (frame !== null || disposed || phase === 'done' || camera === null || inPortrait()) return;
    frame = requestAnimationFrame(onFrame);
  }

  /** 縦向きになった: 予約済みのフレームを取り消し、前回の時刻を忘れる（横に戻ったとき、止めていた時間が一度に進まないように）。 */
  function pauseFrames(): void {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    lastTime = null;
  }

  function onFrame(now: number): void {
    frame = null;
    const live = sim;
    const cam = camera;
    if (disposed || phase === 'done' || live === null || cam === null) return;
    if (inPortrait()) {
      lastTime = null; // 変化の通知より先に来たフレーム: 進めずに止める。横に戻れば change か resize がまた予約する
      return;
    }
    const frameDt = lastTime === null ? 0 : Math.min(Math.max((now - lastTime) / 1000, 0), MAX_FRAME_DT);
    lastTime = now;

    if (phase === 'countdown') {
      tickCountdown(frameDt);
      return;
    }
    advance(live, frameDt);
    // 終わっていれば最後の状態をそのまま描く（途中で終わると prev が古いこともある）
    const alpha = live.isOver() ? 1 : Math.min(1, acc / FIXED_DT);
    drawn = interpolateMarbles(prev, curr, alpha);
    curr.forEach((m, i) => {
      // 大砲の中で隠れているマーブルは、残像も消す
      if (m.status === 'running' && !m.inCannon) trails.push(i, drawn[i], frameDt);
      else trails.clear(i);
      drawn[i].trail = trails.get(i);
    });
    cam.update(frameDt, {
      marbles: curr.map((m) => ({ x: m.x, y: m.y, vx: m.vx, vy: m.vy, active: m.status === 'running' })),
      goal: goalAt,
      firstFinishSeen: curr.some((m) => m.status === 'finished'),
    });
    draw();

    if (live.isOver()) {
      overElapsed = (overElapsed ?? 0) + frameDt;
      if (overElapsed >= RESULT_DELAY_SECONDS) {
        finish();
        return;
      }
    }
    schedule();
  }

  /**
   * カウントダウンのフレーム: 数える時間だけを進め、物理もカメラも動かさずに数字を描く。
   * 3 秒たったら running へ。その最後のフレームの時間は物理に渡さない（次のフレームから、時間を飛ばさずに始まる）。
   */
  function tickCountdown(frameDt: number): void {
    startRecording();
    countdownElapsed += frameDt;
    if (countdownElapsed >= countdownSeconds()) phase = 'running';
    draw();
    schedule();
  }

  /** 物理を進める（DES-14）。最後のステップの前の状態を prev に覚え、補間に使う。ステップがなければ prev・curr はそのまま。 */
  function advance(live: RaceSim, frameDt: number): void {
    const run = stepsForFrame(acc, frameDt);
    acc = run.acc;
    let stepped = false;
    for (let i = 0; i < run.steps && !live.isOver(); i++) {
      if (i === run.steps - 1) prev = live.marbles();
      onEvents(live.step());
      stepped = true;
    }
    if (stepped) curr = live.marbles();
  }

  function onEvents(events: RaceEvent[]): void {
    for (const event of events) {
      switch (event.type) {
        case 'finish':
          addFinishDot(event.marble);
          if (fanfared) ctx.sound.chime();
          else ctx.sound.fanfare();
          fanfared = true;
          break;
        case 'hit':
          ctx.sound.hit(event.marble, event.speed);
          break;
        case 'launch':
          break; // ばね・たいほうの発射は、音を鳴らさない（DES-16 は コツン・ファンファーレ・チャイムだけ）
        case 'out':
          break; // 失格は、結果まで画面に出さない
      }
    }
  }

  /** ゴールした順に、色の丸を右へ足す（REQ-RAC-05）。途中の順位は出さない。 */
  function addFinishDot(marble: number): void {
    const color = MARBLE_COLORS[marble];
    const dot = document.createElement('span');
    dot.className = 'finish-dot';
    dot.dataset.testid = 'finish-dot';
    dot.dataset.color = color;
    dot.style.background = color;
    dots?.append(dot);
    finishedColors.push(color);
  }

  /** 今の状態を描く。 */
  function draw(): void {
    if (renderer === null || camera === null || sim === null || course === null) return;
    const poses = sim.partPoses();
    // 落ちて消えた自由部品は、描かない
    const removed = new Set(freeIds.filter((id) => !poses.has(id)));
    // 大砲がためている自由部品は描かず、ためている大砲は震わせる
    const held = sim.held();
    const countdown = phase === 'countdown' ? countdownFrame(countdownElapsed) : null;
    renderer.draw({ course, poses, removed, hidden: held.parts, charging: held.cannons, marbles: drawn, showSpawn: false, countdown }, camera.view);
  }

  /** レースを終えて結果を出す。走っているマーブルは順位なし（REQ-RAC-07, REQ-RAC-08）。カウントダウン中なら、全員が順位なし。 */
  function finish(): void {
    const live = sim;
    if (el === null || live === null || phase === 'done') return;
    phase = 'done';
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    // end() は走っているマーブルの剛体を消すので、大砲の中にいたマーブルは「ためている」ものでなくなる。先に読んでおく
    const heldMarbles = live.held().marbles;
    const entries = live.end();
    // 結果の下に残る絵: 各マーブルが止まった場所。これ以上は進めない。大砲の中にいたマーブルは、走っているときと同じく描かない
    // （描くと筒の中心にぽつんと出る。ためている自由部品は、end() のあとも大砲の中なので、そのまま描かれない）
    prev = curr = live.marbles();
    drawn = interpolateMarbles(prev, curr, 1);
    for (const index of heldMarbles) if (drawn[index]) drawn[index].hidden = true;
    draw();
    if (endButton) endButton.hidden = true;
    resultEntries = entries;
    recorder?.stopAfter(RECORD_TAIL_SECONDS);
    closeResult = showResult(
      el,
      entries,
      {
        again: restart,
        edit: () => {
          discardRecording();
          router.go({ name: 'editor', courseId });
        },
      },
      resultVideo(),
    );
  }

  // ---- 動画の記録（DES-21, REQ-RAC-12〜14） ----

  /** 記録を始める（カウントダウンの最初のフレーム。画面の大きさが決まっているので動画の大きさも決まる）。作れなければ記録なしでレースは続ける。 */
  function startRecording(): void {
    if (recorder !== null || vp === null) return;
    const made = new RaceRecorder({
      size: videoSize(vp),
      paint: (c, size) => {
        // 縦向きの間と、canvas の形が動画と合っていない間は、新しい絵を写さない（横に戻った直後は、記録の再開が
        // ResizeObserver による canvas の大きさ直しより先に来て、縦長の絵を写してしまう）。動画は前の絵のまま続く
        if (canvas === null || inPortrait() || !sameShape(canvas, size)) return;
        drawVideoFrame(c, canvas, size, { finished: finishedColors, result: resultEntries });
      },
      audio: ctx.sound.recordingStream(),
    });
    recorder = made;
    made.start();
  }

  /** 記録を止めて捨てる（もういっかい・なおす・画面を離れるとき、次の記録を作る前）。記録がなければ、終わっていれば、何も起きない。 */
  function discardRecording(): void {
    recorder?.discard();
    recorder = null;
  }

  /** 縦向きの間と、ページが隠れている間は記録も止める（動画に空白ができず、結果のあとの 2 秒も進まない）。 */
  function syncRecording(): void {
    if (inPortrait() || document.visibilityState === 'hidden') recorder?.pause();
    else recorder?.resume();
  }

  /** 結果に渡す動画。保存の名前は、この動画を記録した形式から（次のレースが始まっても変わらない）。 */
  function resultVideo(): ResultVideo | undefined {
    const made = recorder;
    if (made === null) return undefined;
    return { ready: made.done, save: (blob) => saveVideo(blob, videoFileName(made.type, new Date())) };
  }

  /** もういっかい: 同じコースで、新しい種のレースを最初から。カメラもスタートの表示から。 */
  function restart(): void {
    ctx.sound.unlock(); // もういっかいのタップの中。iOS は止まった音を、タップのたびに動かし直す必要がある
    closeResult?.();
    closeResult = null;
    startRace(); // 記録中なら、その記録は捨てる
    if (vp !== null) {
      camera = new RaceCamera(vp, bounds, startView(vp));
      setDebug('raceCamera', camera);
    }
    if (endButton) endButton.hidden = false;
    draw();
    schedule();
  }

  // ---- 指（カメラだけ。REQ-RAC-04, REQ-GEN-01） ----

  // 何に触れても「何もない所」。タップは何もせず、ドラッグとピンチはカメラを動かす
  const recognizer = new GestureRecognizer(() => ({ kind: 'empty' }));
  const pointers = new Set<number>();
  let dragLast: Vec2 | null = null;

  function onPointer(e: PointerEvent, type: PointerSample['type']): void {
    if (canvas === null) return;
    if (type === 'down') {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        // 捕まえられない指（すでに離れたなど）。そのまま扱う。
      }
      pointers.add(e.pointerId);
    } else {
      if (!pointers.has(e.pointerId)) return;
      if (type !== 'move') pointers.delete(e.pointerId);
    }
    const box = canvas.getBoundingClientRect();
    steer(recognizer.handle({ type, id: e.pointerId, x: e.clientX - box.left, y: e.clientY - box.top }));
  }

  /** 触れている指をすべて忘れる（画面が隠れた・フォーカスを失った・縦向きになったとき）。 */
  function releasePointers(): void {
    steer(recognizer.reset());
    pointers.clear();
  }

  function steer(intents: GestureIntent[]): void {
    for (const intent of intents) {
      switch (intent.type) {
        case 'dragStart':
          dragLast = { x: intent.x, y: intent.y };
          break;
        case 'dragMove':
        case 'dragEnd':
          if (dragLast) camera?.manualPan(intent.x - dragLast.x, intent.y - dragLast.y);
          dragLast = intent.type === 'dragMove' ? { x: intent.x, y: intent.y } : null;
          break;
        case 'dragCancel':
          dragLast = null;
          break;
        case 'pinch':
          camera?.manualPan(intent.dx, intent.dy);
          camera?.manualPinch(intent.scale, { x: intent.cx, y: intent.cy });
          break;
        case 'tap':
          break;
      }
    }
  }

  function listen<E extends Event>(target: EventTarget, type: string, handler: (e: E) => void): void {
    const listener = handler as unknown as EventListener;
    target.addEventListener(type, listener);
    cleanups.push(() => target.removeEventListener(type, listener));
  }

  // ---- 画面 ----

  async function load(): Promise<void> {
    let loaded: Course | null = null;
    try {
      loaded = await ctx.repo.get(courseId);
    } catch (e) {
      console.warn('course load failed', e);
    }
    if (el === null || canvas === null) return; // 読み込み中に画面を離れた
    if (loaded === null) {
      router.go({ name: 'list' });
      return;
    }
    course = loaded;
    bounds = explorableBounds(loaded);
    const start = loaded.parts.find((p) => p.kind === 'start');
    const goal = loaded.parts.find((p) => p.kind === 'goal');
    startAt = start ? { x: start.x, y: start.y } : START_POS;
    goalAt = goal ? { x: goal.x, y: goal.y } : startAt;
    freeIds = loaded.parts.filter(isFree).map((p) => p.id);
    renderer = new Renderer(canvas);

    const target = canvas;
    listen<PointerEvent>(target, 'pointerdown', (e) => onPointer(e, 'down'));
    listen<PointerEvent>(target, 'pointermove', (e) => onPointer(e, 'move'));
    listen<PointerEvent>(target, 'pointerup', (e) => onPointer(e, 'up'));
    listen<PointerEvent>(target, 'pointercancel', (e) => onPointer(e, 'cancel'));
    // 捕まえていた指を失ったら cancel として渡す（渡さないと、その指が押されたままになる）
    listen<PointerEvent>(target, 'lostpointercapture', (e) => onPointer(e, 'cancel'));
    listen(window, 'blur', releasePointers);
    listen(document, 'visibilitychange', releasePointers);
    listen(document, 'visibilitychange', syncRecording);
    orientation = window.matchMedia('(orientation: portrait)');
    listen<MediaQueryListEvent>(orientation, 'change', (e) => {
      if (e.matches) {
        releasePointers();
        pauseFrames();
      } else {
        schedule(); // 横に戻った: lastTime が null なので、最初のフレームは時間 0 で始まり、飛ばない
      }
      syncRecording();
    });

    setDebug('racePhase', () => phase);
    startRace();
    const observer = new ResizeObserver((entries) => {
      const box = entries.at(-1)?.contentRect;
      if (box) resize(box.width, box.height);
    });
    observer.observe(target);
    cleanups.push(() => observer.disconnect());
    const box = target.getBoundingClientRect();
    resize(box.width, box.height);
  }

  return {
    mount(root) {
      const screen = document.createElement('div');
      screen.className = 'screen race-screen';
      screen.dataset.courseId = courseId;

      canvas = document.createElement('canvas');
      canvas.className = 'race-canvas';

      endButton = document.createElement('button');
      endButton.type = 'button';
      endButton.className = 'btn race-end';
      endButton.textContent = COPY.end;
      endButton.addEventListener('click', finish);

      dots = document.createElement('div');
      dots.className = 'finish-dots';

      screen.append(canvas, endButton, dots);
      root.append(screen);
      el = screen;
      void load();
    },
    unmount() {
      disposed = true;
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
      for (const cleanup of cleanups.splice(0)) cleanup();
      discardRecording();
      closeResult?.();
      closeResult = null;
      sim?.dispose();
      sim = null;
      el?.remove();
      el = null;
      // 外した canvas のバッファ（iOS は大きな canvas のメモリをすぐには返さない）を空にしてから手放す
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
      }
      canvas = null;
      endButton = null;
      dots = null;
    },
  };
}

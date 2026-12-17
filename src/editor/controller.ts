import {
  CAMERA_PADDING,
  EDITOR_ZOOM,
  HANDLE_HIT_PX,
  LOOK,
  REJECT_SHAKE_CYCLES,
  REJECT_SHAKE_MS,
  REJECT_SHAKE_PX,
} from '../config';
import { clampSize, courseBounds, createPart, findPart } from '../model/course';
import { localToWorld, pointInPart, worldToLocal } from '../model/geometry';
import type { Course, Part, PartTemplate, ShapePart, Vec2 } from '../model/types';
import { handlePositions } from '../render/handles';
import type { Renderer, Scene } from '../render/renderer';
import {
  baseScale,
  clampView,
  explorableBounds,
  screenToWorld,
  viewScale,
  worldToScreen,
  type CameraView,
  type Viewport,
} from '../render/view';
import { GestureRecognizer, hitTestEditor, type GestureIntent, type HitTarget, type PointerSample } from './gestures';
import type { EditCommand, EditorStore, Selection } from './store';

/** トレイのタイルが出すもの: 部品のひな形か、くぎ。 */
export type TrayItem = PartTemplate | { kind: 'nail' };

type Corner = 'nw' | 'ne' | 'sw' | 'se';

const TILE_ITEMS = new WeakMap<Element, TrayItem>();

/** 要素をトレイのタイルにする。コントローラーは、渡されたトレイの中でこの印の付いた要素を押されたら item を出す。 */
export function markTile(el: Element, item: TrayItem): void {
  TILE_ITEMS.set(el, item);
}

/**
 * 四すみのハンドルで大きさを変えた部品（DES-11）。delta は指が動いた量（世界座標 u）。
 * 反対側の角を部品のローカル座標で固定し、幅と高さを別々に変える。大きさは clampSize で範囲に収める
 * （範囲外は保存できない）。くぎはローカル座標を同じ比で伸ばし、部品の上の同じ場所に残す。
 */
export function resizePart(part: Part, corner: Corner, delta: Vec2): Part {
  const sx = corner === 'ne' || corner === 'se' ? 1 : -1;
  const sy = corner === 'sw' || corner === 'se' ? 1 : -1;
  const d = worldToLocal({ x: 0, y: 0, angle: part.angle }, delta);
  const w = clampSize(part.w + sx * d.x);
  // 大砲は筒の長さより高くならない（縮めると正方形で止まる）。それより背が高いと筒に見えない
  const h = part.kind === 'cannon' ? Math.min(clampSize(part.h + sy * d.y), w) : clampSize(part.h + sy * d.y);
  const anchor = localToWorld(part, { x: (-sx * part.w) / 2, y: (-sy * part.h) / 2 });
  const centre = localToWorld({ ...anchor, angle: part.angle }, { x: (sx * w) / 2, y: (sy * h) / 2 });
  const resized = { ...part, x: centre.x, y: centre.y, w, h };
  if (resized.kind !== 'shape') return resized;
  return { ...resized, nails: resized.nails.map((n) => ({ x: (n.x * w) / part.w, y: (n.y * h) / part.h })) };
}

/** ↻ で回した部品。角度は、中心から見た指の向きが from から to まで回った分だけ増える（-π〜π に直す）。 */
export function rotatePart(part: Part, from: Vec2, to: Vec2): Part {
  const turned = Math.atan2(to.y - part.y, to.x - part.x) - Math.atan2(from.y - part.y, from.x - part.x);
  const angle = part.angle + turned;
  return { ...part, angle: Math.atan2(Math.sin(angle), Math.cos(angle)) };
}

/** はじめの表示: コース全体（courseBounds＋余白）が収まるいちばん大きな zoom（1 まで）で、その中心を見る。 */
function fittedView(course: Course, vp: Viewport): CameraView {
  const b = courseBounds(course);
  const base = baseScale(vp);
  const zoom = Math.min(
    vp.width / (base * (b.maxX - b.minX + 2 * CAMERA_PADDING)),
    vp.height / (base * (b.maxY - b.minY + 2 * CAMERA_PADDING)),
    1,
  );
  return { cx: (b.minX + b.maxX) / 2, cy: (b.minY + b.maxY) / 2, zoom: Math.max(EDITOR_ZOOM[0], zoom) };
}

const minus = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x - b.x, y: a.y - b.y });

/** canvas の上の1本指のドラッグ。from は押し始めの位置（scroll は画面 px、ほかは世界座標 u）。 */
type Drag =
  | { kind: 'scroll'; from: Vec2; view: CameraView }
  | { kind: 'move'; part: Part; from: Vec2 }
  | { kind: 'resize'; part: Part; corner: Corner; from: Vec2 }
  | { kind: 'rotate'; part: Part; from: Vec2 }
  | { kind: 'nail'; part: ShapePart; index: number; from: Vec2 }
  | { kind: 'trash'; part: Part }
  | { kind: 'none' };

/** 指に付いてくる部品。hidden はその間コースから隠す部品（動かしている元の部品）。 */
interface Preview {
  part: Part;
  hidden: string | null;
}

/**
 * トレイのタイルから引っぱり出している途中。el は指を捕まえたタイル。part は最初に動いたときに作る。
 * くぎは avatar（DOM）で見せる。listening は、この指のために window に付けたリスナー（終わったら abort で外す）。
 */
interface TileDrag {
  pointerId: number;
  el: Element;
  item: TrayItem;
  part: Part | null;
  avatar: HTMLElement | null;
  listening: AbortController;
}

/** 置けなかった部品を揺らしている途中。started は最初に描いた時刻。 */
interface Shake extends Preview {
  started: number | null;
}

/**
 * コース作り画面の canvas とトレイの操作（DES-11）。Pointer Events を GestureRecognizer に通し、意図を
 * プレビューの表示とストアの命令に変える。ドラッグの間はプレビューだけを描き、指を離したときに命令を1つ出す。
 * 拒否されたらプレビューを赤くして REJECT_SHAKE_MS だけ揺らし、元の部品を元の場所に描き直す。
 * 表示（view）は、動かすたびに見て回れる範囲（explorableBounds）に収める。描画は変化があったときだけ。
 */
export class EditorController {
  private current: CameraView = { cx: 0, cy: 0, zoom: 1 };
  private vp: Viewport = { width: 0, height: 0 };
  /** はじめの表示を決めたか（canvas の大きさがわかってから1度だけ）。 */
  private fitted = false;
  private readonly recognizer: GestureRecognizer;
  /** canvas に触れている指（トレイからの引き出しと同時には受け付けない）。 */
  private readonly canvasPointers = new Set<number>();
  private drag: Drag | null = null;
  private preview: Preview | null = null;
  private tileDrag: TileDrag | null = null;
  private shake: Shake | null = null;
  /** 置けなかったくぎの avatar（揺らしてから消す）。 */
  private rejectedAvatar: { el: HTMLElement; timer: ReturnType<typeof setTimeout> } | null = null;
  private frame: number | null = null;
  private disposed = false;
  private readonly cleanups: Array<() => void> = [];

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly tray: HTMLElement,
    private readonly store: EditorStore,
    private readonly renderer: Renderer,
  ) {
    this.recognizer = new GestureRecognizer((x, y) =>
      hitTestEditor(store.course, store.selection, this.current, this.vp, { x, y }),
    );

    this.on<PointerEvent>(canvas, 'pointerdown', (e) => this.onCanvasDown(e));
    this.on<PointerEvent>(canvas, 'pointermove', (e) => this.onCanvasPointer(e, 'move'));
    this.on<PointerEvent>(canvas, 'pointerup', (e) => this.onCanvasPointer(e, 'up'));
    this.on<PointerEvent>(canvas, 'pointercancel', (e) => this.onCanvasPointer(e, 'cancel'));
    // 捕まえていた指を失ったら cancel として渡す（渡さないと、その指が押されたままになり、次の押し始めを受け付けない）。
    this.on<PointerEvent>(canvas, 'lostpointercapture', (e) => this.onCanvasPointer(e, 'cancel'));

    // 引き出しの続き（move・up など）は、ドラッグの間だけ window で受ける（onTileDown）。
    this.on<PointerEvent>(tray, 'pointerdown', (e) => this.onTileDown(e));

    // 画面が隠れた・フォーカスを失った・縦向きの「スマホを よこむきに してね」が出たら、触れている指をすべて忘れる。
    this.on(window, 'blur', () => this.cancelAll());
    this.on(document, 'visibilitychange', () => this.cancelAll());
    this.on<MediaQueryListEvent>(window.matchMedia('(orientation: landscape)'), 'change', (e) => {
      if (e.matches) this.cancelAll();
    });

    this.cleanups.push(store.subscribe(() => this.setView(this.current)));

    const observer = new ResizeObserver((entries) => {
      const box = entries.at(-1)?.contentRect;
      if (box) this.resize({ width: box.width, height: box.height });
    });
    observer.observe(canvas);
    this.cleanups.push(() => observer.disconnect());
    const rect = canvas.getBoundingClientRect();
    this.resize({ width: rect.width, height: rect.height });
  }

  /** 今の表示（中心 u と zoom）。 */
  get view(): CameraView {
    return this.current;
  }

  /** トレイのタイルを引き出している途中か（その間、画面はトレイの中身を入れ替えない）。 */
  get draggingTile(): boolean {
    return this.tileDrag !== null;
  }

  /** 世界座標を canvas の上の CSS px に。 */
  worldToScreen(p: Vec2): Vec2 {
    return worldToScreen(p, this.current, this.vp);
  }

  dispose(): void {
    this.disposed = true;
    for (const cleanup of this.cleanups.splice(0)) cleanup();
    if (this.frame !== null) cancelAnimationFrame(this.frame);
    this.frame = null;
    this.endTileDrag()?.avatar?.remove();
    this.dropRejectedAvatar();
  }

  private on<E extends Event>(target: EventTarget, type: string, handler: (e: E) => void): void {
    const listener = handler as unknown as EventListener;
    target.addEventListener(type, listener);
    this.cleanups.push(() => target.removeEventListener(type, listener));
  }

  // ---- 大きさと表示 ----

  private resize(vp: Viewport): void {
    this.vp = vp;
    if (vp.width <= 0 || vp.height <= 0) return; // 隠れている: 描くものがない
    this.renderer.resize(vp, window.devicePixelRatio || 1);
    if (!this.fitted) {
      this.current = fittedView(this.store.course, vp);
      this.fitted = true;
    }
    this.current = clampView(this.current, vp, explorableBounds(this.store.course), EDITOR_ZOOM);
    // 解像度を変えると canvas は消えるので、次のフレームを待たずに描く。
    if (this.frame !== null) cancelAnimationFrame(this.frame);
    this.frame = null;
    this.draw(performance.now());
  }

  /** 表示を見て回れる範囲に収めて変える（REQ-CRS-01, REQ-CRS-02）。部品を端に置くと範囲が広がる。 */
  private setView(view: CameraView): void {
    if (this.vp.width > 0 && this.vp.height > 0) {
      this.current = clampView(view, this.vp, explorableBounds(this.store.course), EDITOR_ZOOM);
    }
    this.requestDraw();
  }

  private toWorld(p: Vec2): Vec2 {
    return screenToWorld(p, this.current, this.vp);
  }

  /** 画面上の点（clientX, clientY）を canvas の CSS px に。 */
  private canvasPoint(e: PointerEvent): Vec2 {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  // ---- 描画（変化があったときに1フレームだけ） ----

  private requestDraw(): void {
    if (this.frame !== null || this.disposed) return;
    this.frame = requestAnimationFrame((time) => {
      this.frame = null;
      this.draw(time);
    });
  }

  private draw(now: number): void {
    if (this.disposed || this.vp.width <= 0 || this.vp.height <= 0) return;
    const shown = this.preview ? { ...this.preview, rejected: false } : this.shaken(now);
    const scene: Scene = {
      course: this.store.course,
      ghosts: this.store.ghosts,
      selection: this.store.selection,
      preview: shown && { part: shown.part, rejected: shown.rejected },
      removed: shown?.hidden ? new Set([shown.hidden]) : undefined,
      showSpawn: true,
      cannonPaths: true,
    };
    this.renderer.draw(scene, this.current);
    if (this.shake) this.requestDraw(); // 揺れ終わるまで描き続ける
  }

  /** 揺らしている部品の、時刻 now の姿。揺れ終わったら null（元の部品が元の場所に描かれる）。 */
  private shaken(now: number): (Preview & { rejected: boolean }) | null {
    const shake = this.shake;
    if (!shake) return null;
    shake.started ??= now;
    const t = (now - shake.started) / REJECT_SHAKE_MS;
    if (t >= 1) {
      this.shake = null;
      return null;
    }
    const px = REJECT_SHAKE_PX * Math.sin(2 * Math.PI * REJECT_SHAKE_CYCLES * t) * (1 - t);
    const dx = px / viewScale(this.current, this.vp);
    return { part: { ...shake.part, x: shake.part.x + dx }, hidden: shake.hidden, rejected: true };
  }

  private select(selection: Selection | null): void {
    this.store.selection = selection; // ストアは選択の変化を知らせないので、自分で描き直す
    this.requestDraw();
  }

  /** 命令を出す。拒否されたら、shown（置こうとした姿）を揺らしてから消す。 */
  private commit(cmd: EditCommand, shown: Part, hidden: string | null): void {
    this.preview = null;
    if (!this.store.apply(cmd).ok) this.shake = { part: shown, hidden, started: null };
    this.requestDraw();
  }

  // ---- canvas の指 ----

  private onCanvasDown(e: PointerEvent): void {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (this.tileDrag) return; // トレイから引き出している間は受け付けない
    e.preventDefault();
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {
      // 捕まえられない指（すでに離れたなど）。そのまま扱う。
    }
    this.canvasPointers.add(e.pointerId);
    this.run(this.recognizer.handle({ type: 'down', id: e.pointerId, ...this.canvasPoint(e) }));
  }

  private onCanvasPointer(e: PointerEvent, type: Exclude<PointerSample['type'], 'down'>): void {
    if (!this.canvasPointers.has(e.pointerId)) return;
    if (type !== 'move') this.canvasPointers.delete(e.pointerId);
    this.run(this.recognizer.handle({ type, id: e.pointerId, ...this.canvasPoint(e) }));
  }

  /** 触れている指をすべて忘れ、ドラッグとトレイからの引き出しを取り消す。 */
  private cancelAll(): void {
    this.run(this.recognizer.reset());
    this.canvasPointers.clear();
    if (this.tileDrag) this.cancelTileDrag();
  }

  private run(intents: GestureIntent[]): void {
    for (const intent of intents) {
      switch (intent.type) {
        case 'tap':
          this.tap(intent.target);
          break;
        case 'dragStart':
          this.dragStart(intent.target, { x: intent.x, y: intent.y });
          break;
        case 'dragMove':
          this.dragMove({ x: intent.x, y: intent.y });
          break;
        case 'dragEnd':
          this.dragEnd({ x: intent.x, y: intent.y });
          break;
        case 'dragCancel':
          this.dragCancel();
          break;
        case 'pinch':
          this.pinch(intent);
          break;
      }
    }
  }

  /** 部品・くぎは選ぶ（くぎに当たるのは、部品を選んでいるときのその部品のくぎか、選んであるくぎだけ）、何もない所は選択を外す、🗑 は消す。↻ と四すみは何もしない。 */
  private tap(target: HitTarget): void {
    switch (target.kind) {
      case 'part':
        this.select({ kind: 'part', partId: target.partId });
        break;
      case 'nail':
        this.select({ kind: 'nail', partId: target.partId, index: target.index });
        break;
      case 'empty':
        this.select(null);
        break;
      case 'handle':
        if (target.handle === 'trash') this.store.apply({ type: 'delete', partId: target.partId });
        break;
    }
  }

  private dragStart(target: HitTarget, at: Vec2): void {
    this.shake = null;
    const from = this.toWorld(at);
    const part = target.kind === 'empty' ? undefined : findPart(this.store.course, target.partId);
    if (target.kind === 'empty') {
      this.drag = { kind: 'scroll', from: at, view: this.current };
    } else if (!part) {
      this.drag = { kind: 'none' };
    } else if (target.kind === 'part') {
      this.drag = { kind: 'move', part, from }; // 選んでいなくても、すぐ動かせる
    } else if (target.kind === 'nail') {
      const sel = this.store.selection;
      const selected = sel?.kind === 'nail' && sel.partId === part.id && sel.index === target.index;
      if (part.kind !== 'shape' || !part.nails[target.index]) {
        this.drag = { kind: 'none' };
      } else if (selected) {
        this.drag = { kind: 'nail', part, index: target.index, from }; // 選んであるくぎだけが、ドラッグで動く
      } else {
        this.drag = { kind: 'move', part, from }; // 部品を選んでいるだけなら、くぎの上からでも部品が動く（くぎも付いてくる）
      }
    } else if (target.handle === 'trash') {
      this.drag = { kind: 'trash', part };
    } else if (target.handle === 'rotate') {
      this.drag = { kind: 'rotate', part, from };
    } else {
      this.drag = { kind: 'resize', part, corner: target.handle, from };
    }
  }

  /** ドラッグの途中・終わりの指の位置（画面 px）での、部品の姿。部品を動かすドラッグでなければ null。 */
  private dragged(drag: Drag, at: Vec2): Part | null {
    const p = this.toWorld(at);
    switch (drag.kind) {
      case 'move':
        return { ...drag.part, x: drag.part.x + p.x - drag.from.x, y: drag.part.y + p.y - drag.from.y };
      case 'resize':
        return resizePart(drag.part, drag.corner, minus(p, drag.from));
      case 'rotate':
        return rotatePart(drag.part, drag.from, p);
      case 'nail': {
        const local = worldToLocal(drag.part, this.nailPoint(drag, at));
        return { ...drag.part, nails: drag.part.nails.map((n, i) => (i === drag.index ? local : n)) };
      }
      default:
        return null;
    }
  }

  /** くぎのドラッグで、くぎが今ある世界座標（押し始めの指とくぎのずれを保つ）。 */
  private nailPoint(drag: Extract<Drag, { kind: 'nail' }>, at: Vec2): Vec2 {
    const start = localToWorld(drag.part, drag.part.nails[drag.index]);
    const p = this.toWorld(at);
    return { x: start.x + p.x - drag.from.x, y: start.y + p.y - drag.from.y };
  }

  /** 何もない所のドラッグは、中身が指についてくるようにスクロールする。 */
  private scrolledView(drag: Extract<Drag, { kind: 'scroll' }>, at: Vec2): CameraView {
    const s = viewScale(drag.view, this.vp);
    return { ...drag.view, cx: drag.view.cx - (at.x - drag.from.x) / s, cy: drag.view.cy - (at.y - drag.from.y) / s };
  }

  private dragMove(at: Vec2): void {
    const drag = this.drag;
    if (!drag) return;
    if (drag.kind === 'scroll') {
      this.setView(this.scrolledView(drag, at));
      return;
    }
    const part = this.dragged(drag, at);
    if (!part) return;
    this.preview = { part, hidden: part.id };
    this.requestDraw();
  }

  private dragEnd(at: Vec2): void {
    const drag = this.drag;
    this.drag = null;
    if (!drag) return;
    switch (drag.kind) {
      case 'scroll':
        this.setView(this.scrolledView(drag, at));
        return;
      case 'trash': {
        // 🗑 の上で離したときだけ消す（押したまま指をずらしたら、やめたことにする）。
        const trash = handlePositions(drag.part, this.current, this.vp).trash;
        if (Math.hypot(trash.x - at.x, trash.y - at.y) <= HANDLE_HIT_PX) {
          this.store.apply({ type: 'delete', partId: drag.part.id });
        }
        return;
      }
      case 'nail': {
        const shown = this.dragged(drag, at)!;
        const point = this.nailPoint(drag, at);
        // 部品の外へ引っぱり出したら、くぎを抜く。
        const cmd: EditCommand = pointInPart(drag.part, point, 0)
          ? { type: 'moveNail', partId: drag.part.id, index: drag.index, point }
          : { type: 'deleteNail', partId: drag.part.id, index: drag.index };
        this.commit(cmd, shown, drag.part.id);
        return;
      }
      case 'move':
      case 'resize':
      case 'rotate': {
        const shown = this.dragged(drag, at)!;
        this.commit({ type: 'update', part: shown }, shown, drag.part.id);
        return;
      }
      case 'none':
        return;
    }
  }

  /** ドラッグの取り消し（2本目の指など）: プレビューを捨て、スクロールなら表示を元に戻す。 */
  private dragCancel(): void {
    const drag = this.drag;
    this.drag = null;
    this.preview = null;
    if (drag?.kind === 'scroll') this.setView(drag.view);
    else this.requestDraw();
  }

  /** ピンチ: 2本の指の中点にある世界の点が、指についてくるように拡大縮小と移動をする。 */
  private pinch(p: Extract<GestureIntent, { type: 'pinch' }>): void {
    const vp = this.vp;
    const anchor = screenToWorld({ x: p.cx - p.dx, y: p.cy - p.dy }, this.current, vp);
    const zoom = Math.min(EDITOR_ZOOM[1], Math.max(EDITOR_ZOOM[0], this.current.zoom * p.scale));
    const s = baseScale(vp) * zoom;
    this.setView({ cx: anchor.x - (p.cx - vp.width / 2) / s, cy: anchor.y - (p.cy - vp.height / 2) / s, zoom });
  }

  // ---- トレイ ----

  /** 押された要素を含むタイル（トレイの中で markTile されたもの）。 */
  private tileAt(target: EventTarget | null): { el: Element; item: TrayItem } | null {
    for (let el = target instanceof Element ? target : null; el && this.tray.contains(el); el = el.parentElement) {
      const item = TILE_ITEMS.get(el);
      if (item) return { el, item };
    }
    return null;
  }

  private onTileDown(e: PointerEvent): void {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (this.tileDrag || this.canvasPointers.size > 0) return;
    const tile = this.tileAt(e.target);
    if (!tile) return;
    e.preventDefault();
    try {
      // タイルが指を捕まえておく。canvas の上へ出ても、続きのイベントはタイルに届く。
      tile.el.setPointerCapture(e.pointerId);
    } catch {
      // 捕まえられない指。続きは指の下の要素に届くが、window で受けるので追える。
    }
    this.shake = null;
    // 続きは window で受ける。捕まえたタイルが DOM から外れると、lostpointercapture は document に、
    // 離した指の pointerup は指の下の要素（canvas など）に届き、どちらもトレイを通らないため。
    const listening = new AbortController();
    const id = e.pointerId;
    const follow = (type: string, handler: (ev: PointerEvent) => void): void => {
      window.addEventListener(type, (ev) => {
        if (ev instanceof PointerEvent && ev.pointerId === id) handler(ev);
      }, { signal: listening.signal });
    };
    follow('pointermove', (ev) => this.onTileMove(ev));
    follow('pointerup', (ev) => this.onTileUp(ev));
    follow('pointercancel', () => this.cancelTileDrag());
    follow('lostpointercapture', (ev) => this.onTileLostCapture(ev));
    this.tileDrag = { pointerId: id, el: tile.el, item: tile.item, part: null, avatar: null, listening };
  }

  private onTileMove(e: PointerEvent): void {
    const drag = this.tileDrag;
    if (!drag) return;
    const p = this.toWorld(this.canvasPoint(e));
    if (drag.item.kind === 'nail') {
      this.moveAvatar(drag, e);
      return;
    }
    drag.part = drag.part ? { ...drag.part, x: p.x, y: p.y } : createPart(drag.item, p);
    this.preview = { part: drag.part, hidden: null };
    this.requestDraw();
  }

  /** canvas の上で離したら置く。トレイ（canvas の外）の上で離したら取り消す。 */
  private onTileUp(e: PointerEvent): void {
    if (!this.tileDrag) return;
    const at = this.canvasPoint(e);
    const overCanvas = at.x >= 0 && at.y >= 0 && at.x <= this.vp.width && at.y <= this.vp.height;
    if (!overCanvas) {
      this.cancelTileDrag();
      return;
    }
    const drag = this.endTileDrag()!;
    const point = this.toWorld(at);
    if (drag.item.kind === 'nail') {
      const placed = this.store.apply({ type: 'addNail', point }).ok;
      if (drag.avatar) this.dropAvatar(drag.avatar, !placed);
      return;
    }
    const part = drag.part ? { ...drag.part, x: point.x, y: point.y } : createPart(drag.item, point);
    this.commit({ type: 'add', part }, part, null);
  }

  /**
   * 捕まえていたタイルが指を失ったら取り消す。タイルの中の子要素あての lostpointercapture（タッチでブラウザが
   * 最初に子要素を捕まえ、タイルに移したとき）は無視する。タイルが DOM から外れたときは document あてに来る。
   */
  private onTileLostCapture(e: PointerEvent): void {
    const drag = this.tileDrag;
    if (!drag || (e.target !== drag.el && drag.el.isConnected)) return;
    this.cancelTileDrag();
  }

  private cancelTileDrag(): void {
    this.endTileDrag()?.avatar?.remove();
    this.preview = null;
    this.requestDraw();
  }

  /** 引き出しを終える（window のリスナーを外す）。終えたドラッグを返す。 */
  private endTileDrag(): TileDrag | null {
    const drag = this.tileDrag;
    this.tileDrag = null;
    drag?.listening.abort();
    return drag;
  }

  /** くぎは部品ではないので、canvas ではなく、指に付いてくる DOM の丸で見せる。大きさは canvas に描くくぎと同じ。 */
  private moveAvatar(drag: TileDrag, e: PointerEvent): void {
    if (!drag.avatar) {
      drag.avatar = document.createElement('div');
      drag.avatar.className = 'nail-avatar';
      document.body.append(drag.avatar);
    }
    const scale = viewScale(this.current, this.vp);
    const size = 2 * Math.max(LOOK.nail.minPx, LOOK.nail.radiusU * scale);
    Object.assign(drag.avatar.style, {
      left: `${e.clientX}px`,
      top: `${e.clientY}px`,
      width: `${size}px`,
      height: `${size}px`,
    });
  }

  /** 置けたくぎの avatar はすぐ消す。置けなかったら揺らしてから消す。 */
  private dropAvatar(avatar: HTMLElement, rejected: boolean): void {
    if (!rejected) {
      avatar.remove();
      return;
    }
    this.dropRejectedAvatar();
    avatar.classList.add('nail-avatar-rejected');
    avatar.style.animationDuration = `${REJECT_SHAKE_MS}ms`;
    this.rejectedAvatar = { el: avatar, timer: setTimeout(() => this.dropRejectedAvatar(), REJECT_SHAKE_MS) };
  }

  private dropRejectedAvatar(): void {
    if (!this.rejectedAvatar) return;
    clearTimeout(this.rejectedAvatar.timer);
    this.rejectedAvatar.el.remove();
    this.rejectedAvatar = null;
  }
}

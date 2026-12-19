import {
  CANNON_CHARGE_SECONDS,
  CANNON_PATH,
  COUNTDOWN,
  GHOST_ALPHA,
  GRID_DOT,
  GRID_LINE,
  LOOK,
  MARBLE_COLORS,
  MARBLE_RADIUS,
  THUMB_JPEG_QUALITY,
  THUMB_MARGIN,
} from '../config';
import type { Selection } from '../editor/store';
import { courseBounds, findPart } from '../model/course';
import { localToWorld, partAabb, type Aabb } from '../model/geometry';
import type { Course, ForcePart, Part, Pose, Vec2 } from '../model/types';
import { isMarker } from '../physics/query';
import { cannonPath, type CannonPath, type Ghost } from '../sim/ghosts';
import { spawnPositions } from '../sim/raceSim';
import { handlePositions } from './handles';
import {
  boldFont,
  COLORS,
  createTextures,
  drawIcon,
  drawMarkerIcon,
  drawPartBody,
  ICON,
  nailRadius,
  tracePartOutline,
  type Textures,
} from './textures';
import {
  baseScale,
  isOnScreen,
  screenToWorld,
  viewScale,
  worldToScreen,
  type CameraView,
  type Viewport,
} from './view';

/** 1個のマーブルの描画指定。trail は古い順の世界座標で、空か省略なら残像なし。hidden なら（残像も）描かない（大砲の中にいる）。 */
export interface MarbleDraw {
  x: number;
  y: number;
  angle: number;
  color: string;
  trail?: Vec2[];
  hidden?: boolean;
}

export interface Scene {
  course: Course;
  /** 動いている部品の今の姿勢（レース中の自由部品）。ないものはコースに書かれた位置で描く。 */
  poses?: Map<string, Pose>;
  /** レース中に落ちて消えた部品。描かない。 */
  removed?: Set<string>;
  /** 大砲がためている部品。描かない。 */
  hidden?: Set<string>;
  /** ためている大砲の id → ための進み（0〜1）。ためた時間に比例して大きくなる振れ幅で、筒の向きに震わせて描く。 */
  charging?: Map<string, number>;
  marbles?: MarbleDraw[];
  ghosts?: Ghost[];
  selection?: Selection | null;
  /** 指に付いてくる部品。rejected なら置けない印を付ける。 */
  preview?: { part: Part; rejected: boolean } | null;
  /** 編集中、スタートの中に8色のマーブルを並べて見せる。 */
  showSpawn?: boolean;
  /** true なら、コースの大砲（removed のものを除く）と preview の大砲の、玉の通り道を帯で描く（コース作りだけ。DES-15）。 */
  cannonPaths?: boolean;
  /** レース前のカウントダウンの数字（DES-21 の countdownFrame()）。画面の中央に、いちばん手前に描く。なければ描かない。 */
  countdown?: { digit: number; scale: number; alpha: number } | null;
}

const isCannon = (part: Part): part is ForcePart => part.kind === 'cannon';

/**
 * 描く大砲の通り道の一覧（DES-15）。cannonPaths が true のときだけ。コースの大砲のうち removed のもの（ドラッグ中の元の姿）を除き、
 * preview が大砲ならそれ（指に付いている姿）を足す。
 */
export function cannonPathsFor(scene: Scene): CannonPath[] {
  if (!scene.cannonPaths) return [];
  const cannons = scene.course.parts.filter((part): part is ForcePart => isCannon(part) && !scene.removed?.has(part.id));
  if (scene.preview && isCannon(scene.preview.part)) cannons.push(scene.preview.part);
  return cannons.map((cannon) => cannonPath(cannon, scene.course));
}

const TAU = 2 * Math.PI;

/**
 * ためている大砲を筒の向きにずらす量（u。DES-15）。progress はための進み（0〜1）、seconds はためた秒数。
 * 振れ幅は progress に比例して LOOK.cannon.shake まで大きくなり、毎秒 LOOK.cannon.shakeHz 回振れる。
 */
export function cannonShake(progress: number, seconds: number): number {
  return LOOK.cannon.shake * progress * Math.sin(TAU * LOOK.cannon.shakeHz * seconds);
}

/** ためている大砲は、筒の向きに cannonShake だけずらした姿にする。 */
function shaken(part: Part, progress: number | undefined): Part {
  if (progress === undefined) return part;
  const u = cannonShake(progress, progress * CANNON_CHARGE_SECONDS);
  return { ...part, x: part.x + u * Math.cos(part.angle), y: part.y + u * Math.sin(part.angle) };
}

/** 乱数が常に 0.5 を返すと、出発位置のゆらぎ（±SPAWN_JITTER）がちょうど 0 になる。 */
const NO_JITTER = (): number => 0.5;

function withPose(part: Part, pose: Pose): Part {
  return { ...part, x: pose.x, y: pose.y, angle: pose.angle };
}

/** Canvas 2D の描画器（DES-15）。モジュールの読み込みでは DOM に触れない。 */
export class Renderer {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly textures: Textures;
  private vp: Viewport;
  private dpr = 1;
  /** 外接矩形は部品オブジェクトごとに覚える（編集すると新しいオブジェクトになる）。 */
  private readonly boxes = new WeakMap<Part, Aabb>();

  constructor(private readonly canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas is not available');
    this.ctx = ctx;
    this.textures = createTextures(ctx);
    this.vp = { width: canvas.width, height: canvas.height };
  }

  /** 表示領域（CSS px）と devicePixelRatio を決める。canvas の解像度は dpr 倍にする。 */
  resize(vp: Viewport, dpr: number): void {
    this.vp = vp;
    this.dpr = dpr;
    this.canvas.width = Math.round(vp.width * dpr);
    this.canvas.height = Math.round(vp.height * dpr);
  }

  draw(scene: Scene, view: CameraView): void {
    const { ctx, vp, dpr } = this;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
    drawBackground(ctx, scene.course, view, vp);
    this.drawCannonPaths(scene, view);
    this.drawParts(scene, view);
    this.drawGhosts(scene, view);
    if (scene.showSpawn) this.drawSpawn(scene.course, view);
    this.drawMarbles(scene.marbles ?? [], view);
    this.drawPreview(scene.preview, view);
    this.drawSelection(scene, view);
    this.drawCountdown(scene.countdown);
  }

  private boxOf(part: Part): Aabb {
    let box = this.boxes.get(part);
    if (!box) {
      box = partAabb(part);
      this.boxes.set(part, box);
    }
    return box;
  }

  /**
   * 大砲の通り道の帯（REQ-EDT-09）。遅い軌跡を行き、速い軌跡を帰る多角形を半透明で塗り、両端の軌跡を玉の直径の太さで、丸い端・丸い角でなぞる。
   * 部品とマーブルの下に描く。
   */
  private drawCannonPaths(scene: Scene, view: CameraView): void {
    const paths = cannonPathsFor(scene);
    if (paths.length === 0) return;
    const { ctx, vp } = this;
    const screen = (points: Vec2[]): Vec2[] => points.map((p) => worldToScreen(p, view, vp));
    const trace = (points: Vec2[]): void => {
      points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    };
    ctx.save();
    ctx.globalAlpha = CANNON_PATH.alpha;
    ctx.fillStyle = COLORS.cannonPath;
    ctx.strokeStyle = COLORS.cannonPath;
    ctx.lineWidth = 2 * MARBLE_RADIUS * viewScale(view, vp);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const path of paths) {
      const slow = screen(path.slow);
      const fast = screen(path.fast);
      ctx.beginPath();
      trace([...slow, ...[...fast].reverse()]);
      ctx.closePath();
      ctx.fill();
      for (const edge of [slow, fast]) {
        ctx.beginPath();
        trace(edge);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  /** 画面に入る部品だけ描く（REQ-ENV-04）。動いている部品は姿勢が変わるので、その場で外接矩形を求める。大砲がためている部品は描かない。 */
  private drawParts(scene: Scene, view: CameraView): void {
    const { ctx, vp, textures } = this;
    for (const part of scene.course.parts) {
      if (scene.removed?.has(part.id) || scene.hidden?.has(part.id)) continue;
      const pose = scene.poses?.get(part.id);
      const shown = pose ? withPose(part, pose) : part;
      if (!isOnScreen(pose ? partAabb(shown) : this.boxOf(part), view, vp)) continue;
      paintPart(ctx, shaken(shown, scene.charging?.get(part.id)), view, vp, textures);
    }
  }

  /** 動いてしまう部品を、落ち着く先の姿で半透明に描き ⚠ を付ける。落ちて消えるものは元の位置に ⚠ と ↓（REQ-EDT-08）。 */
  private drawGhosts(scene: Scene, view: CameraView): void {
    const { ctx, vp, textures } = this;
    for (const ghost of scene.ghosts ?? []) {
      const part = findPart(scene.course, ghost.partId);
      if (!part || scene.removed?.has(part.id)) continue;
      const shown = ghost.pose ? withPose(part, ghost.pose) : part;
      if (!isOnScreen(partAabb(shown), view, vp)) continue;
      const centre = worldToScreen(shown, view, vp);
      if (ghost.pose) {
        paintPart(ctx, shown, view, vp, textures, { alpha: GHOST_ALPHA });
        drawIcon(ctx, ICON.warn, centre, LOOK.warnPx);
      } else {
        drawIcon(ctx, ICON.warn, { x: centre.x, y: centre.y - LOOK.warnPx / 2 }, LOOK.warnPx);
        drawIcon(ctx, ICON.fall, { x: centre.x, y: centre.y + LOOK.warnPx / 2 }, LOOK.warnPx, COLORS.fallArrow);
      }
    }
  }

  /** スタートの中の8色。レースの出発位置と同じ並べ方（ゆらぎなし）。 */
  private drawSpawn(course: Course, view: CameraView): void {
    const start = course.parts.find((p) => p.kind === 'start');
    if (!start) return;
    const at = spawnPositions({ x: start.x, y: start.y, angle: 0 }, NO_JITTER);
    this.drawMarbles(
      at.map((p, i) => ({ x: p.x, y: p.y, angle: 0, color: MARBLE_COLORS[i % MARBLE_COLORS.length] })),
      view,
    );
  }

  private drawMarbles(marbles: MarbleDraw[], view: CameraView): void {
    const { ctx, vp } = this;
    const scale = viewScale(view, vp);
    const radius = Math.max(LOOK.marble.minPx, MARBLE_RADIUS * scale);
    const visible = (p: Vec2): boolean =>
      p.x >= -radius && p.y >= -radius && p.x <= vp.width + radius && p.y <= vp.height + radius;

    for (const m of marbles) {
      if (m.hidden) continue;
      const trail = m.trail ?? [];
      // 古いほど薄く、小さく。
      trail.forEach((point, i) => {
        const at = worldToScreen(point, view, vp);
        if (!visible(at)) return;
        const age = (i + 1) / (trail.length + 1);
        ctx.globalAlpha = LOOK.trail.alpha * age;
        ctx.fillStyle = m.color;
        ctx.beginPath();
        ctx.arc(at.x, at.y, radius * (LOOK.trail.shrink + (1 - LOOK.trail.shrink) * age), 0, TAU);
        ctx.fill();
      });
      ctx.globalAlpha = 1;

      const c = worldToScreen(m, view, vp);
      if (!visible(c)) continue;
      ctx.beginPath();
      ctx.arc(c.x, c.y, radius, 0, TAU);
      ctx.fillStyle = m.color;
      ctx.fill();
      ctx.strokeStyle = COLORS.marbleEdge;
      ctx.lineWidth = Math.max(LOOK.marble.edgeMinPx, radius * LOOK.marble.edgeRatio);
      ctx.stroke();
      // 回転とともに回る白い筋。転がっているのが見える。
      ctx.beginPath();
      ctx.arc(c.x, c.y, radius * LOOK.marble.streakRadius, m.angle, m.angle + LOOK.marble.streakSweep);
      ctx.strokeStyle = COLORS.marbleStreak;
      ctx.lineWidth = radius * LOOK.marble.streakWidth;
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.lineCap = 'butt';
    }
  }

  private drawPreview(preview: Scene['preview'], view: CameraView): void {
    if (!preview) return;
    paintPart(this.ctx, preview.part, view, this.vp, this.textures, {
      alpha: LOOK.previewAlpha,
      rejected: preview.rejected,
    });
  }

  /** カウントダウンの数字（REQ-RAC-12）。画面の中央に、白い太字に濃い縁取り。大きさは表示の短い辺 × sizeRatio × scale（縦向きでも幅からはみ出さない）、透明度は alpha。 */
  private drawCountdown(countdown: Scene['countdown']): void {
    if (!countdown) return;
    const { ctx, vp } = this;
    const px = Math.min(vp.width, vp.height) * COUNTDOWN.sizeRatio * countdown.scale;
    const text = String(countdown.digit);
    ctx.save();
    ctx.globalAlpha = countdown.alpha;
    ctx.font = boldFont(px);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = px * LOOK.countdown.outlineRatio;
    ctx.strokeStyle = COLORS.countdownEdge;
    ctx.strokeText(text, vp.width / 2, vp.height / 2);
    ctx.fillStyle = COLORS.countdown;
    ctx.fillText(text, vp.width / 2, vp.height / 2);
    ctx.restore();
  }

  /** 選択枠（青い点線）とハンドル、または選んだくぎの輪（REQ-EDT-03）。スタート・ゴールは枠だけ。 */
  private drawSelection(scene: Scene, view: CameraView): void {
    const { ctx, vp } = this;
    const selection = scene.selection;
    if (!selection || scene.removed?.has(selection.partId)) return;
    const part = findPart(scene.course, selection.partId);
    if (!part) return;
    const pose = scene.poses?.get(part.id);
    const shown = pose ? withPose(part, pose) : part;
    const { selection: look } = LOOK;

    if (selection.kind === 'nail') {
      if (shown.kind !== 'shape' || !shown.nails[selection.index]) return;
      const at = worldToScreen(localToWorld(shown, shown.nails[selection.index]), view, vp);
      const scale = viewScale(view, vp);
      ctx.beginPath();
      ctx.arc(at.x, at.y, nailRadius(scale) * scale + look.nailRingGapPx, 0, TAU);
      ctx.strokeStyle = COLORS.selection;
      ctx.lineWidth = look.nailRingPx;
      ctx.stroke();
      return;
    }

    const h = handlePositions(shown, view, vp);
    ctx.save();
    ctx.strokeStyle = COLORS.selection;
    ctx.lineWidth = look.linePx;
    ctx.setLineDash([...look.dash]);
    ctx.beginPath();
    ctx.moveTo(h.nw.x, h.nw.y);
    ctx.lineTo(h.ne.x, h.ne.y);
    ctx.lineTo(h.se.x, h.se.y);
    ctx.lineTo(h.sw.x, h.sw.y);
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
    if (isMarker(shown)) return; // スタート・ゴールは動かすだけなので、ハンドルを出さない（DES-11）

    // ↻ は枠の上辺中央から棒でつなぐ。
    ctx.beginPath();
    ctx.moveTo((h.nw.x + h.ne.x) / 2, (h.nw.y + h.ne.y) / 2);
    ctx.lineTo(h.rotate.x, h.rotate.y);
    ctx.strokeStyle = COLORS.selection;
    ctx.lineWidth = look.linePx;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(h.rotate.x, h.rotate.y, look.rotateRadiusPx, 0, TAU);
    ctx.fillStyle = COLORS.selection;
    ctx.fill();
    drawIcon(ctx, ICON.rotate, h.rotate, look.iconPx, COLORS.handleIcon);

    ctx.beginPath();
    ctx.arc(h.trash.x, h.trash.y, look.trashRadiusPx, 0, TAU);
    ctx.fillStyle = COLORS.handleFill;
    ctx.fill();
    ctx.strokeStyle = COLORS.trashEdge;
    ctx.stroke();
    drawIcon(ctx, ICON.trash, h.trash, look.iconPx);

    for (const corner of [h.nw, h.ne, h.sw, h.se]) {
      const s = look.cornerPx;
      ctx.beginPath();
      ctx.rect(corner.x - s / 2, corner.y - s / 2, s, s);
      ctx.fillStyle = COLORS.handleFill;
      ctx.fill();
      ctx.strokeStyle = COLORS.selection;
      ctx.stroke();
    }
  }
}

/** 部品を1つ描く。ローカル座標（回転・拡大済み）で本体を、画面座標で旗を描く。 */
function paintPart(
  ctx: CanvasRenderingContext2D,
  part: Part,
  view: CameraView,
  vp: Viewport,
  textures: Textures,
  opts: { alpha?: number; rejected?: boolean } = {},
): void {
  const scale = viewScale(view, vp);
  const c = worldToScreen(part, view, vp);
  ctx.save();
  ctx.globalAlpha = opts.alpha ?? 1;
  ctx.save();
  ctx.translate(c.x, c.y);
  ctx.rotate(part.angle);
  ctx.scale(scale, scale);
  drawPartBody(ctx, part, textures, scale);
  if (opts.rejected) {
    tracePartOutline(ctx, part);
    ctx.fillStyle = COLORS.rejected;
    ctx.fill();
    ctx.strokeStyle = COLORS.rejectedEdge;
    ctx.lineWidth = LOOK.rejectedPx / scale;
    ctx.stroke();
  }
  ctx.restore();
  drawMarkerIcon(ctx, part, view, vp);
  ctx.restore();
}

/**
 * 背景（REQ-RAC-11, REQ-CRS-03）。世界の外は暗い色。世界の中は、世界座標に固定した模様
 * （GRID_DOT ごとの点、GRID_LINE ごとの薄い線）を描くので、カメラが動くと模様が流れて速さが見える。
 */
function drawBackground(ctx: CanvasRenderingContext2D, course: Course, view: CameraView, vp: Viewport): void {
  ctx.fillStyle = COLORS.outside;
  ctx.fillRect(0, 0, vp.width, vp.height);

  const topLeft = worldToScreen({ x: 0, y: 0 }, view, vp);
  const bottomRight = worldToScreen({ x: course.width, y: course.height }, view, vp);
  const x0 = Math.max(0, topLeft.x);
  const y0 = Math.max(0, topLeft.y);
  const x1 = Math.min(vp.width, bottomRight.x);
  const y1 = Math.min(vp.height, bottomRight.y);
  if (x1 <= x0 || y1 <= y0) return;
  ctx.fillStyle = COLORS.world;
  ctx.fillRect(x0, y0, x1 - x0, y1 - y0);

  const from = screenToWorld({ x: x0, y: y0 }, view, vp);
  const to = screenToWorld({ x: x1, y: y1 }, view, vp);

  ctx.beginPath();
  for (let gx = Math.ceil(from.x / GRID_LINE) * GRID_LINE; gx <= to.x; gx += GRID_LINE) {
    const sx = worldToScreen({ x: gx, y: 0 }, view, vp).x;
    ctx.moveTo(sx, y0);
    ctx.lineTo(sx, y1);
  }
  for (let gy = Math.ceil(from.y / GRID_LINE) * GRID_LINE; gy <= to.y; gy += GRID_LINE) {
    const sy = worldToScreen({ x: 0, y: gy }, view, vp).y;
    ctx.moveTo(x0, sy);
    ctx.lineTo(x1, sy);
  }
  ctx.strokeStyle = COLORS.gridLine;
  ctx.lineWidth = LOOK.grid.linePx;
  ctx.stroke();

  ctx.fillStyle = COLORS.gridDot;
  const dot = LOOK.grid.dotPx;
  for (let gx = Math.ceil(from.x / GRID_DOT) * GRID_DOT; gx <= to.x; gx += GRID_DOT) {
    const sx = worldToScreen({ x: gx, y: 0 }, view, vp).x;
    for (let gy = Math.ceil(from.y / GRID_DOT) * GRID_DOT; gy <= to.y; gy += GRID_DOT) {
      const sy = worldToScreen({ x: 0, y: gy }, view, vp).y;
      ctx.fillRect(sx - dot / 2, sy - dot / 2, dot, dot);
    }
  }
}

/**
 * コースの縮小画像（JPEG の data URL。DES-15, DES-17）。部品のある範囲（courseBounds＋THUMB_MARGIN）を、
 * 縦横比を保って中央に収め、残りは背景色で埋める。世界全体ではなく部品のある範囲を描く。
 */
export function renderThumbnail(course: Course, width: number, height: number): string {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas is not available');
  ctx.fillStyle = COLORS.world;
  ctx.fillRect(0, 0, width, height);

  const b = courseBounds(course);
  const vp: Viewport = { width, height };
  const scale = Math.min(
    width / (b.maxX - b.minX + 2 * THUMB_MARGIN),
    height / (b.maxY - b.minY + 2 * THUMB_MARGIN),
  );
  const view: CameraView = { cx: (b.minX + b.maxX) / 2, cy: (b.minY + b.maxY) / 2, zoom: scale / baseScale(vp) };
  const textures = createTextures(ctx);
  for (const part of course.parts) paintPart(ctx, part, view, vp, textures);
  return canvas.toDataURL('image/jpeg', THUMB_JPEG_QUALITY);
}

import { FAN_RANGE, LOOK } from '../config';
import { localToWorld, partOutline } from '../model/geometry';
import type { ForcePart, MarkerPart, Part, ShapePart, Vec2 } from '../model/types';
import { viewScale, worldToScreen, type CameraView, type Viewport } from './view';

/**
 * 部品・背景・ハンドルの色と絵柄（DES-15）。見た目の基準は、ブレインストーミングの見本 A
 * （.superpowers/brainstorm/1143-1797040955/content/editor-layout.html）。
 * 数値は config.ts の LOOK、色はここ。このモジュールは読み込んだだけでは DOM に触れない（Canvas は関数の中で作る）。
 */
export const COLORS = {
  outside: '#37474f',
  world: '#f6fafd',
  gridDot: '#c5d5e3',
  gridLine: '#dfe9f2',
  stoneTop: '#a7adb3',
  stoneBottom: '#868c93',
  stoneEdge: '#6b7076',
  woodBase: '#dda466',
  woodStripe: '#c98f52',
  woodEdge: '#a8713c',
  nailOuter: '#37474f',
  nailInner: '#cfd8dc',
  springPlate: '#e57373',
  springPlateEdge: '#b71c1c',
  springCoil: '#555555',
  cannonTube: '#546e7a',
  cannonEdge: '#263238',
  cannonPath: '#546e7a',
  fanRotor: '#eceff1',
  fanBlade: '#90a4ae',
  wind: '#90caf9',
  selection: '#1976d2',
  handleFill: '#ffffff',
  handleIcon: '#ffffff',
  trashEdge: '#e53935',
  rejected: 'rgba(229, 57, 53, 0.45)',
  rejectedEdge: '#e53935',
  fallArrow: '#e53935',
  marbleEdge: 'rgba(0, 0, 0, 0.35)',
  /** 動画の形と違う横長の絵を収めたときの、上下（左右）の余白。 */
  videoBars: '#000000',
  marbleStreak: 'rgba(255, 255, 255, 0.9)',
  countdown: '#ffffff',
  countdownEdge: '#263238',
  videoBackdrop: 'rgba(0, 0, 0, 0.45)',
  resultPanel: '#ffffff',
  resultText: '#212121',
  resultRow: '#fff3cd',
  resultRowOut: '#e0e0e0',
  resultDotEdge: 'rgba(0, 0, 0, 0.2)',
} as const;

export const ICON = {
  start: '🚩',
  goal: '🏁',
  warn: '⚠️',
  fall: '↓',
  rotate: '↻',
  trash: '🗑',
} as const;

/** 画面の文字（style.css の body と同じ丸ゴシック）。 */
const TEXT_FAMILY = '"Hiragino Maru Gothic ProN", "Hiragino Kaku Gothic ProN", "BIZ UDPGothic", "Yu Gothic", "Meiryo", sans-serif';
const ICON_FAMILY = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
const TAU = 2 * Math.PI;

/** 画面ごとに作り直さなくてよい、Canvas から作る絵柄。 */
export interface Textures {
  wood: CanvasPattern;
}

/** 木目のパターンを作る。Canvas を作るので、読み込み時ではなく、描画の準備のときに呼ぶ。 */
export function createTextures(ctx: CanvasRenderingContext2D): Textures {
  const size = LOOK.wood.tilePx;
  const tile = document.createElement('canvas');
  tile.width = size;
  tile.height = size;
  const t = tile.getContext('2d');
  if (!t) throw new Error('2D canvas is not available');
  t.fillStyle = COLORS.woodBase;
  t.fillRect(0, 0, size, size);
  t.fillStyle = COLORS.woodStripe;
  t.fillRect(0, 0, size * LOOK.wood.stripeRatio, size);
  const wood = ctx.createPattern(tile, 'repeat');
  if (!wood) throw new Error('Could not create the wood pattern');
  // 絵柄は部品のローカル座標（1 = 1u）で貼られるので、タイルが LOOK.wood.tileU になるよう縮める。
  const k = LOOK.wood.tileU / size;
  wood.setTransform({ a: k, d: k });
  return { wood };
}

/** 数字・文字を canvas に太字で描くためのフォント。 */
export function boldFont(px: number): string {
  return `bold ${px}px ${TEXT_FAMILY}`;
}

/** アイコン（絵文字・記号）用のフォント。 */
export function iconFont(px: number): string {
  return `${px}px ${ICON_FAMILY}`;
}

/** 画面座標 at を中心に、アイコンを大きさ px で描く。 */
export function drawIcon(ctx: CanvasRenderingContext2D, text: string, at: Vec2, px: number, color?: string): void {
  ctx.font = iconFont(px);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (color) ctx.fillStyle = color;
  ctx.fillText(text, at.x, at.y);
}

/** 部品の外形をパスにする（ローカル座標）。まるは滑らかな楕円。 */
export function tracePartOutline(ctx: CanvasRenderingContext2D, part: Part): void {
  ctx.beginPath();
  if (part.kind === 'shape' && part.shape === 'circle') {
    ctx.ellipse(0, 0, part.w / 2, part.h / 2, 0, 0, TAU);
    return;
  }
  partOutline(part).forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.closePath();
}

/** くぎの半径（u）。小さく見えても指で見つけられるよう、画面上の最小の大きさがある。 */
export function nailRadius(scale: number): number {
  return Math.max(LOOK.nail.minPx, LOOK.nail.radiusU * scale) / scale;
}

/**
 * 部品の本体を描く。ctx は部品のローカル座標（原点が中心、回転済み、1 = 1u）にしておく。scale は 1u あたりの画面 px で、
 * 線の太さを画面上で一定にするために使う。スタート・ゴールの旗は画面座標で描く（drawMarkerIcon）。
 */
export function drawPartBody(ctx: CanvasRenderingContext2D, part: Part, textures: Textures, scale: number): void {
  ctx.lineJoin = 'round';
  switch (part.kind) {
    case 'shape':
      drawShape(ctx, part, textures, scale);
      break;
    case 'spring':
      drawSpring(ctx, part, scale);
      break;
    case 'cannon':
      drawCannon(ctx, part, scale);
      break;
    case 'fan':
      drawFan(ctx, part, scale);
      break;
    case 'start':
    case 'goal':
      drawSlab(ctx, part, scale);
      break;
  }
}

/** 旗（スタート）とゴールの印を、画面座標で、部品の上に描く。 */
export function drawMarkerIcon(ctx: CanvasRenderingContext2D, part: Part, view: CameraView, vp: Viewport): void {
  if (part.kind !== 'start' && part.kind !== 'goal') return;
  const px = Math.max(LOOK.marker.iconMinPx, LOOK.marker.iconU * viewScale(view, vp));
  const at = worldToScreen(localToWorld(part, { x: 0, y: -part.h / 2 - LOOK.marker.iconU / 2 }), view, vp);
  drawIcon(ctx, part.kind === 'start' ? ICON.start : ICON.goal, at, px);
}

function stone(ctx: CanvasRenderingContext2D, top: number, bottom: number): CanvasGradient {
  const g = ctx.createLinearGradient(0, top, 0, bottom);
  g.addColorStop(0, COLORS.stoneTop);
  g.addColorStop(1, COLORS.stoneBottom);
  return g;
}

/** 今のパスを塗って、輪郭線を引く。 */
function paint(ctx: CanvasRenderingContext2D, fill: CanvasGradient | CanvasPattern | string, edge: string, scale: number): void {
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = LOOK.outlinePx / scale;
  ctx.stroke();
}

function drawShape(ctx: CanvasRenderingContext2D, part: ShapePart, textures: Textures, scale: number): void {
  tracePartOutline(ctx, part);
  if (part.mobility === 'free') paint(ctx, textures.wood, COLORS.woodEdge, scale);
  else paint(ctx, stone(ctx, -part.h / 2, part.h / 2), COLORS.stoneEdge, scale);
  for (const nail of part.nails) drawNail(ctx, nail, scale);
}

function drawNail(ctx: CanvasRenderingContext2D, at: Vec2, scale: number): void {
  const r = nailRadius(scale);
  ctx.fillStyle = COLORS.nailOuter;
  ctx.beginPath();
  ctx.arc(at.x, at.y, r, 0, TAU);
  ctx.fill();
  ctx.fillStyle = COLORS.nailInner;
  ctx.beginPath();
  ctx.arc(at.x, at.y, r * LOOK.nail.innerRatio, 0, TAU);
  ctx.fill();
}

/** ばね: 下に石の土台、ジグザグのコイル、上（ローカル −y。センサーがある面）に赤い板。 */
function drawSpring(ctx: CanvasRenderingContext2D, part: ForcePart, scale: number): void {
  const { spring } = LOOK;
  const hw = part.w / 2;
  const hh = part.h / 2;
  const plateH = part.h * spring.plate;
  const baseH = part.h * spring.base;
  const yBase = hh - baseH;
  const yPlate = -hh + plateH;
  const swing = part.w * spring.amplitude;
  const segments = spring.coils * 2;

  ctx.beginPath();
  ctx.moveTo(0, yBase);
  for (let i = 1; i < segments; i++) {
    ctx.lineTo(i % 2 === 1 ? -swing : swing, yBase + ((yPlate - yBase) * i) / segments);
  }
  ctx.lineTo(0, yPlate);
  ctx.strokeStyle = COLORS.springCoil;
  ctx.lineWidth = spring.coilPx / scale;
  ctx.stroke();

  ctx.beginPath();
  ctx.rect(-hw, yBase, part.w, baseH);
  paint(ctx, stone(ctx, yBase, hh), COLORS.stoneEdge, scale);

  ctx.beginPath();
  ctx.roundRect(-hw, -hh, part.w, plateH, plateH * spring.plateCorner);
  paint(ctx, COLORS.springPlate, COLORS.springPlateEdge, scale);
}

/**
 * 大砲: 青灰色の筒。砲口はローカル +x（暗い楕円）、後ろに石の軸（その真上が入口）。
 * 飾りは短い方の辺 s に合わせて大きさを決めるので、どんな大きさでも筒からはみ出さない。
 * 軸は砲口の楕円の手前で止まるよう、狭いときは小さくする。
 */
function drawCannon(ctx: CanvasRenderingContext2D, part: ForcePart, scale: number): void {
  const { cannon } = LOOK;
  const hw = part.w / 2;
  const hh = part.h / 2;
  const s = Math.min(part.w, part.h);

  ctx.beginPath();
  ctx.roundRect(-hw, -hh, part.w, part.h, s * cannon.corner);
  paint(ctx, COLORS.cannonTube, COLORS.cannonEdge, scale);

  const muzzleX = hw - s * cannon.muzzleInset;
  const muzzleRx = s * cannon.muzzleWidth;
  ctx.beginPath();
  ctx.ellipse(muzzleX, 0, muzzleRx, part.h * cannon.muzzleHeight, 0, 0, TAU);
  ctx.fillStyle = COLORS.cannonEdge;
  ctx.fill();

  const hubX = -hw + s / 2;
  const hub = Math.min(s * cannon.hub, muzzleX - muzzleRx - hubX - s * cannon.hubGap);
  if (hub <= 0) return;
  ctx.beginPath();
  ctx.arc(hubX, 0, hub, 0, TAU);
  paint(ctx, stone(ctx, -hub, hub), COLORS.stoneEdge, scale);
}

/** 扇風機: 石の台に羽根の円。風（ローカル +x）は、前面から FAN_RANGE の長さの青い点線で見せる。 */
function drawFan(ctx: CanvasRenderingContext2D, part: ForcePart, scale: number): void {
  const { fan } = LOOK;
  const hw = part.w / 2;
  const hh = part.h / 2;

  ctx.beginPath();
  ctx.roundRect(-hw, -hh, part.w, part.h, Math.min(part.w, part.h) * fan.corner);
  paint(ctx, stone(ctx, -hh, hh), COLORS.stoneEdge, scale);

  const r = Math.min(part.w, part.h) * fan.rotor;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, TAU);
  paint(ctx, COLORS.fanRotor, COLORS.stoneEdge, scale);
  ctx.fillStyle = COLORS.fanBlade;
  const sector = TAU / fan.blades;
  for (let k = 0; k < fan.blades; k++) {
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, r * fan.blade, k * sector + fan.bladeGap, (k + 1) * sector - fan.bladeGap);
    ctx.closePath();
    ctx.fill();
  }

  ctx.save();
  ctx.globalAlpha *= fan.windAlpha;
  ctx.strokeStyle = COLORS.wind;
  ctx.lineWidth = fan.windPx / scale;
  ctx.setLineDash([...fan.windDash]);
  ctx.beginPath();
  for (const row of fan.windRows) {
    ctx.moveTo(hw, row * part.h);
    ctx.lineTo(hw + FAN_RANGE, row * part.h);
  }
  ctx.stroke();
  ctx.restore();
}

/** スタート・ゴールの石の台。 */
function drawSlab(ctx: CanvasRenderingContext2D, part: MarkerPart, scale: number): void {
  ctx.beginPath();
  ctx.roundRect(-part.w / 2, -part.h / 2, part.w, part.h, part.h * LOOK.marker.corner);
  paint(ctx, stone(ctx, -part.h / 2, part.h / 2), COLORS.stoneEdge, scale);
}

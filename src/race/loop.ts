import { FIXED_DT, MAX_STEPS_PER_FRAME, TRAIL_FRAMES, TRAIL_MIN_SPEED } from '../config';
import type { Vec2 } from '../model/types';
import type { MarbleDraw } from '../render/renderer';
import type { MarbleView } from '../sim/raceSim';

/**
 * 1フレームで回す物理ステップ数と、持ち越す時間（DES-14）。acc は前のフレームの持ち越し、frameDt はこのフレームの経過秒。
 * 回すのは FIXED_DT ずつの整数回で、端数は次のフレームへ。MAX_STEPS_PER_FRAME に達したら余りは捨てる
 * （復帰直後のワープと、処理落ちが処理落ちを呼ぶ連鎖を防ぐ。REQ-ENV-04）。
 */
export function stepsForFrame(acc: number, frameDt: number): { steps: number; acc: number } {
  const total = acc + (Number.isFinite(frameDt) && frameDt > 0 ? frameDt : 0);
  const steps = Math.floor(total / FIXED_DT);
  if (steps >= MAX_STEPS_PER_FRAME) return { steps: MAX_STEPS_PER_FRAME, acc: 0 };
  // 割り算の丸めで steps が 1 多くなると、引き算が負になる
  return { steps, acc: Math.max(0, total - steps * FIXED_DT) };
}

/** from から to へ、近いほうの向きに回したときの差（-π〜π）。 */
function shortestTurn(from: number, to: number): number {
  const d = to - from;
  if (d > Math.PI) return d - 2 * Math.PI;
  if (d < -Math.PI) return d + 2 * Math.PI;
  return d;
}

/**
 * 直前と今の物理状態の間を alpha（= acc / FIXED_DT。0〜1）で補間した、描画用のマーブル（REQ-RAC-11）。
 * 位置は線形、角度は近い向きへ回す。直前の状態がないマーブルは今の場所に描く。順序と色は curr のとおり。
 * 大砲の中にいる（今の状態が inCannon）マーブルは hidden にする。
 */
export function interpolateMarbles(prev: MarbleView[], curr: MarbleView[], alpha: number): MarbleDraw[] {
  return curr.map((m) => {
    const p = prev[m.index];
    if (!p) return { x: m.x, y: m.y, angle: m.angle, color: m.color, hidden: m.inCannon };
    return {
      x: p.x + (m.x - p.x) * alpha,
      y: p.y + (m.y - p.y) * alpha,
      angle: p.angle + shortestTurn(p.angle, m.angle) * alpha,
      color: m.color,
      hidden: m.inCannon,
    };
  });
}

/** マーブル1個の残像。last は前回の位置で、速さを測るために覚える。 */
interface Trail {
  last: Vec2 | null;
  points: Vec2[];
}

/**
 * マーブルごとの残像（REQ-RAC-11）。描いた位置を frames 個まで古い順に覚える。
 * 前回の位置からの速さが minSpeed 以下（または前回がない）なら、残像を空にする。
 */
export class TrailBuffer {
  private readonly trails = new Map<number, Trail>();

  constructor(
    private readonly frames: number = TRAIL_FRAMES,
    private readonly minSpeed: number = TRAIL_MIN_SPEED,
  ) {}

  /** index のマーブルが dt 秒かけて p に来た。dt が 0 以下や非有限なら速さがわからないので何もしない。 */
  push(index: number, p: Vec2, dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    const trail = this.trailOf(index);
    const speed = trail.last ? Math.hypot(p.x - trail.last.x, p.y - trail.last.y) / dt : 0;
    trail.last = { x: p.x, y: p.y };
    if (!(speed > this.minSpeed)) {
      trail.points = [];
      return;
    }
    trail.points.push({ x: p.x, y: p.y });
    if (trail.points.length > this.frames) trail.points.shift();
  }

  /** 古い順の位置。呼び出し側が持っていてよい（中身は以後変わらない）。 */
  get(index: number): Vec2[] {
    return this.trails.get(index)?.points.slice() ?? [];
  }

  /** 残像を消し、速さの基準になる前回の位置も忘れる（ゴール・失格したマーブル）。 */
  clear(index: number): void {
    this.trails.delete(index);
  }

  private trailOf(index: number): Trail {
    let trail = this.trails.get(index);
    if (!trail) {
      trail = { last: null, points: [] };
      this.trails.set(index, trail);
    }
    return trail;
  }
}

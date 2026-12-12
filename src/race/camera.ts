import {
  CAMERA_LOOKAHEAD,
  CAMERA_LOOKAHEAD_MAX,
  CAMERA_PADDING,
  CAMERA_SMOOTHING,
  GOAL_HOLD_SECONDS,
  MANUAL_CAMERA_TIMEOUT,
  RACE_ZOOM,
} from '../config';
import type { Aabb } from '../model/geometry';
import type { Vec2 } from '../model/types';
import { baseScale, clampView, screenToWorld, visibleSize } from '../render/view';
import type { CameraView, Viewport } from '../render/view';

/** カメラが毎フレーム受け取るレースの状況。 */
export interface CameraFrame {
  marbles: { x: number; y: number; vx: number; vy: number; active: boolean }[];
  goal: Vec2;
  firstFinishSeen: boolean;
}

type Marble = CameraFrame['marbles'][number];

function clamp(v: number, limit: number): number {
  return Math.min(limit, Math.max(-limit, v));
}

function isFiniteView(v: CameraView): boolean {
  return Number.isFinite(v.cx) && Number.isFinite(v.cy) && Number.isFinite(v.zoom);
}

/** 非有限の速度は 0 として扱う。 */
function finiteOrZero(v: number): number {
  return Number.isFinite(v) ? v : 0;
}

/**
 * レースカメラ（DES-13）。走行中のマーブル全員を映し、進む先を少し広く映し、最初のゴールのあと 2 秒はゴールを映し、
 * 指で動かされたら 3 秒だけ手を引く。
 */
export class RaceCamera {
  private current: CameraView;
  private currentMode: 'auto' | 'goal' | 'manual' = 'auto';
  /** ゴールを映し始めたか（レースにつき 1 回）。 */
  private holdStarted = false;
  private holdElapsed = 0;
  private manualElapsed = 0;

  constructor(
    private readonly vp: Viewport,
    private readonly bounds: Aabb,
    initial: CameraView,
  ) {
    // 画面の大きさがまだ 0 などで丸められないときは、初期の表示のまま（NaN にしない）
    const clamped = clampView(initial, vp, bounds, RACE_ZOOM);
    this.current = isFiniteView(clamped) ? clamped : { ...initial };
  }

  get mode(): 'auto' | 'goal' | 'manual' {
    return this.currentMode;
  }

  get view(): CameraView {
    return { ...this.current };
  }

  /** 今のモードで目指す表示。手動のときは今の表示のまま。 */
  target(frame: CameraFrame): CameraView {
    if (this.currentMode === 'manual') return this.clamp(this.current);
    if (this.currentMode === 'goal') {
      return this.clamp({ cx: frame.goal.x, cy: frame.goal.y, zoom: RACE_ZOOM[1] });
    }
    // 位置が非有限のマーブルは数えない（1 個の NaN でカメラ全体を壊さない）
    return this.autoTarget(frame.marbles.filter((m) => m.active && Number.isFinite(m.x) && Number.isFinite(m.y)));
  }

  update(dtSeconds: number, frame: CameraFrame): CameraView {
    // 非有限・負の経過時間は 0 として扱う（タイマーが止まったり、目標から遠ざかったりしない）
    const dt = Number.isFinite(dtSeconds) && dtSeconds > 0 ? dtSeconds : 0;
    if (frame.firstFinishSeen && !this.holdStarted) {
      this.holdStarted = true;
      if (this.currentMode !== 'manual') {
        this.currentMode = 'goal';
        this.holdElapsed = 0;
      }
    }
    if (this.currentMode === 'goal') {
      this.holdElapsed += dt;
      if (this.holdElapsed >= GOAL_HOLD_SECONDS) this.currentMode = 'auto';
    } else if (this.currentMode === 'manual') {
      this.manualElapsed += dt;
      if (this.manualElapsed >= MANUAL_CAMERA_TIMEOUT) this.currentMode = 'auto';
      return this.view;
    }
    const t = this.target(frame);
    const k = 1 - Math.exp(-CAMERA_SMOOTHING * dt);
    this.current = this.clamp({
      cx: this.current.cx + (t.cx - this.current.cx) * k,
      cy: this.current.cy + (t.cy - this.current.cy) * k,
      zoom: this.current.zoom + (t.zoom - this.current.zoom) * k,
    });
    return this.view;
  }

  /** 指のドラッグ。中身が指についてくるので、中心は指と逆向きに動く。 */
  manualPan(dxPx: number, dyPx: number): void {
    if (!Number.isFinite(dxPx) || !Number.isFinite(dyPx)) return;
    const s = baseScale(this.vp) * this.current.zoom;
    this.current = this.clamp({
      cx: this.current.cx - dxPx / s,
      cy: this.current.cy - dyPx / s,
      zoom: this.current.zoom,
    });
    this.touched();
  }

  /** 指のピンチ。centerPx の下の世界の点が画面上で動かないように拡大・縮小する。 */
  manualPinch(scale: number, centerPx: Vec2): void {
    const valid = Number.isFinite(scale) && scale > 0 && Number.isFinite(centerPx.x) && Number.isFinite(centerPx.y);
    if (!valid) return;
    const anchor = screenToWorld(centerPx, this.current, this.vp);
    const zoom = Math.min(RACE_ZOOM[1], Math.max(RACE_ZOOM[0], this.current.zoom * scale));
    const s = baseScale(this.vp) * zoom;
    this.current = this.clamp({
      cx: anchor.x - (centerPx.x - this.vp.width / 2) / s,
      cy: anchor.y - (centerPx.y - this.vp.height / 2) / s,
      zoom,
    });
    this.touched();
  }

  private touched(): void {
    this.currentMode = 'manual';
    this.manualElapsed = 0;
  }

  /** 範囲に収める。計算が非有限になった（画面の大きさが 0 など）ときは、今の表示のまま。 */
  private clamp(view: CameraView): CameraView {
    const clamped = clampView(view, this.vp, this.bounds, RACE_ZOOM);
    return isFiniteView(clamped) ? clamped : { ...this.current };
  }

  private autoTarget(active: Marble[]): CameraView {
    if (active.length === 0) return this.clamp(this.current);
    const box = {
      minX: Math.min(...active.map((m) => m.x)),
      maxX: Math.max(...active.map((m) => m.x)),
      minY: Math.min(...active.map((m) => m.y)),
      maxY: Math.max(...active.map((m) => m.y)),
    };
    // 全員が余白つきで入る zoom。RACE_ZOOM[0] を下回るなら、いちばん多く固まっている窓を映す
    const full = visibleSize(this.vp, 1);
    const fit = Math.min(
      full.w / (box.maxX - box.minX + 2 * CAMERA_PADDING),
      full.h / (box.maxY - box.minY + 2 * CAMERA_PADDING),
    );
    let zoom: number = Math.min(RACE_ZOOM[1], fit);
    let center: Vec2 = { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 };
    let framed = active;
    if (fit < RACE_ZOOM[0]) {
      zoom = RACE_ZOOM[0];
      ({ center, members: framed } = this.largestCluster(active, zoom));
    }
    // 先読み: 映している群れの平均速度 × 0.3 秒だけ進む先へ。見える幅・高さの 1/4 まで
    const size = visibleSize(this.vp, zoom);
    const mean = (pick: (m: Marble) => number): number =>
      framed.reduce((sum, m) => sum + finiteOrZero(pick(m)), 0) / framed.length;
    return this.clamp({
      cx: center.x + clamp(mean((m) => m.vx) * CAMERA_LOOKAHEAD, size.w * CAMERA_LOOKAHEAD_MAX),
      cy: center.y + clamp(mean((m) => m.vy) * CAMERA_LOOKAHEAD, size.h * CAMERA_LOOKAHEAD_MAX),
      zoom,
    });
  }

  /**
   * zoom で見える窓（縦横）に入るマーブルが最も多い群れ。同数なら群れの中心が下（先へ進んだ側）。active は 1 つ以上。
   * 窓は「左端がどれかのマーブルの x、上端がどれかのマーブルの y」のものを調べる。窓を各マーブルの真ん中に置くと、
   * 窓にぎりぎり入る群れ（例: 縦に 16u 離れた 2 個）の片方を落とすため。映す中心は、群れの外接矩形の中心
   * （群れの広がりは窓以下なので、全員が入る）。
   */
  private largestCluster(active: Marble[], zoom: number): { center: Vec2; members: Marble[] } {
    const size = visibleSize(this.vp, zoom);
    const middle = (values: number[]): number => (Math.min(...values) + Math.max(...values)) / 2;
    const clusters = active.flatMap((left) =>
      active.map((top) => {
        const members = active.filter(
          (m) => m.x >= left.x && m.x <= left.x + size.w && m.y >= top.y && m.y <= top.y + size.h,
        );
        return { members, center: { x: middle(members.map((m) => m.x)), y: middle(members.map((m) => m.y)) } };
      }),
    );
    // left = top = 同じマーブルの窓には少なくとも 1 個入るので、空の窓は最大にならない
    return clusters.reduce((best, c) =>
      c.members.length > best.members.length ||
      (c.members.length === best.members.length && c.center.y > best.center.y)
        ? c
        : best,
    );
  }
}

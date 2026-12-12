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
    this.current = clampView(initial, vp, bounds, RACE_ZOOM);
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
    return this.autoTarget(frame.marbles.filter((m) => m.active));
  }

  update(dt: number, frame: CameraFrame): CameraView {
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

  private clamp(view: CameraView): CameraView {
    return clampView(view, this.vp, this.bounds, RACE_ZOOM);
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
      framed.reduce((sum, m) => sum + pick(m), 0) / framed.length;
    return this.clamp({
      cx: center.x + clamp(mean((m) => m.vx) * CAMERA_LOOKAHEAD, size.w * CAMERA_LOOKAHEAD_MAX),
      cy: center.y + clamp(mean((m) => m.vy) * CAMERA_LOOKAHEAD, size.h * CAMERA_LOOKAHEAD_MAX),
      zoom,
    });
  }

  /** 各マーブルを中心にした窓のうち、入るマーブルが最も多いもの。同数なら中心が下（先へ進んだ側）。active は 1 つ以上。 */
  private largestCluster(active: Marble[], zoom: number): { center: Vec2; members: Marble[] } {
    const size = visibleSize(this.vp, zoom);
    const windows = active.map((c) => ({
      center: { x: c.x, y: c.y },
      members: active.filter((m) => Math.abs(m.x - c.x) <= size.w / 2 && Math.abs(m.y - c.y) <= size.h / 2),
    }));
    return windows.reduce((best, w) =>
      w.members.length > best.members.length ||
      (w.members.length === best.members.length && w.center.y > best.center.y)
        ? w
        : best,
    );
  }
}

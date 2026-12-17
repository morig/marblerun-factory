import { SCREEN_H, SCREEN_W } from '../config';
import { courseBounds } from '../model/course';
import type { Aabb } from '../model/geometry';
import type { Course, Vec2 } from '../model/types';

/** canvas の表示領域（CSS px）。 */
export interface Viewport {
  width: number;
  height: number;
}

/** 見ている中心（世界座標 u）と、baseScale に対する拡大率。 */
export interface CameraView {
  cx: number;
  cy: number;
  zoom: number;
}

/** zoom 1 のときの 1u あたりの px。短いほうの辺（縦向きなら横幅、横向きなら高さ）に SCREEN_H (9u) がちょうど見える。 */
export function baseScale(vp: Viewport): number {
  return Math.min(vp.width, vp.height) / SCREEN_H;
}

/** 今の 1u あたりの px。 */
export function viewScale(view: CameraView, vp: Viewport): number {
  return baseScale(vp) * view.zoom;
}

export function worldToScreen(p: Vec2, view: CameraView, vp: Viewport): Vec2 {
  const s = viewScale(view, vp);
  return { x: vp.width / 2 + (p.x - view.cx) * s, y: vp.height / 2 + (p.y - view.cy) * s };
}

export function screenToWorld(p: Vec2, view: CameraView, vp: Viewport): Vec2 {
  const s = viewScale(view, vp);
  return { x: view.cx + (p.x - vp.width / 2) / s, y: view.cy + (p.y - vp.height / 2) / s };
}

/** 見える世界の広さ（u）。 */
export function visibleSize(vp: Viewport, zoom: number): { w: number; h: number } {
  const s = baseScale(vp) * zoom;
  return { w: vp.width / s, h: vp.height / s };
}

/**
 * 見て回れる範囲（REQ-CRS-01, REQ-CRS-02）。全部品の外接矩形を、左右に画面1枚分の幅、上下に画面1枚分の高さだけ広げ、
 * 世界の広さ [0, width] × [0, height] で切ったもの。部品を端に置くほど広がる。
 */
export function explorableBounds(course: Course): Aabb {
  const b = courseBounds(course);
  return {
    minX: Math.max(0, b.minX - SCREEN_W),
    minY: Math.max(0, b.minY - SCREEN_H),
    maxX: Math.min(course.width, b.maxX + SCREEN_W),
    maxY: Math.min(course.height, b.maxY + SCREEN_H),
  };
}

/** 中心 c・半幅 half の見える範囲を [min, max] に収める。範囲のほうが狭いときは中央。 */
function clampAxis(c: number, half: number, min: number, max: number): number {
  if (max - min <= 2 * half) return (min + max) / 2;
  return Math.min(max - half, Math.max(min + half, c));
}

/** zoom を範囲に収め、見える範囲が bounds からはみ出さないよう中心を動かす。見える範囲のほうが大きい軸は bounds の中央に置く。 */
export function clampView(
  view: CameraView,
  vp: Viewport,
  bounds: Aabb,
  zoomRange: readonly [number, number],
): CameraView {
  const zoom = Math.min(zoomRange[1], Math.max(zoomRange[0], view.zoom));
  const size = visibleSize(vp, zoom);
  return {
    cx: clampAxis(view.cx, size.w / 2, bounds.minX, bounds.maxX),
    cy: clampAxis(view.cy, size.h / 2, bounds.minY, bounds.maxY),
    zoom,
  };
}

/** 箱が画面に入るか（描く部品を選ぶ。REQ-ENV-04）。画面の縁にちょうど触れていても入る。 */
export function isOnScreen(box: Aabb, view: CameraView, vp: Viewport): boolean {
  const size = visibleSize(vp, view.zoom);
  const halfW = size.w / 2;
  const halfH = size.h / 2;
  return (
    box.maxX >= view.cx - halfW &&
    box.minX <= view.cx + halfW &&
    box.maxY >= view.cy - halfH &&
    box.minY <= view.cy + halfH
  );
}

import { ELLIPSE_SEGMENTS } from '../config';
import type { Part, Pose, Vec2 } from './types';

export interface Aabb {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** ローカル座標の点を世界座標へ。y 下向きで、角度は時計回りが正。 */
export function localToWorld(pose: Pose, p: Vec2): Vec2 {
  const cos = Math.cos(pose.angle);
  const sin = Math.sin(pose.angle);
  return { x: pose.x + cos * p.x - sin * p.y, y: pose.y + sin * p.x + cos * p.y };
}

/** 世界座標の点をローカル座標へ。localToWorld の逆。 */
export function worldToLocal(pose: Pose, p: Vec2): Vec2 {
  const cos = Math.cos(pose.angle);
  const sin = Math.sin(pose.angle);
  const dx = p.x - pose.x;
  const dy = p.y - pose.y;
  return { x: cos * dx + sin * dy, y: -sin * dx + cos * dy };
}

/** 部品の外形（ローカル座標、中心が原点の凸多角形）。力部品とマーカーは本体の長方形。 */
export function partOutline(part: Part): Vec2[] {
  const hw = part.w / 2;
  const hh = part.h / 2;
  if (part.kind === 'shape') {
    if (part.shape === 'triangle') {
      return [{ x: 0, y: -hh }, { x: hw, y: hh }, { x: -hw, y: hh }];
    }
    if (part.shape === 'circle') {
      const points: Vec2[] = [];
      for (let k = 0; k < ELLIPSE_SEGMENTS; k++) {
        const t = (2 * Math.PI * k) / ELLIPSE_SEGMENTS;
        points.push({ x: hw * Math.cos(t), y: hh * Math.sin(t) });
      }
      return points;
    }
  }
  return [{ x: -hw, y: -hh }, { x: hw, y: -hh }, { x: hw, y: hh }, { x: -hw, y: hh }];
}

/** 外形を世界座標に移した外接する軸平行の箱。 */
export function partAabb(part: Part): Aabb {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of partOutline(part)) {
    const w = localToWorld(part, p);
    minX = Math.min(minX, w.x);
    minY = Math.min(minY, w.y);
    maxX = Math.max(maxX, w.x);
    maxY = Math.max(maxY, w.y);
  }
  return { minX, minY, maxX, maxY };
}

/** 点が凸多角形の内側にあるか。頂点の並びが時計回りでも反時計回りでもよい。 */
function insideConvex(poly: Vec2[], p: Vec2): boolean {
  let sign = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const cross = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
    if (cross === 0) continue;
    const s = cross > 0 ? 1 : -1;
    if (sign === 0) sign = s;
    else if (s !== sign) return false;
  }
  return true;
}

function distanceToSegment(p: Vec2, a: Vec2, b: Vec2): number {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const lenSq = abx * abx + aby * aby;
  const t = lenSq === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby) / lenSq));
  return Math.hypot(p.x - (a.x + t * abx), p.y - (a.y + t * aby));
}

/** 許容距離 tol（u）つきの当たり判定。外形の内側か、外形の辺から tol 以内なら true。 */
export function pointInPart(part: Part, p: Vec2, tol: number): boolean {
  const local = worldToLocal(part, p);
  const poly = partOutline(part);
  if (insideConvex(poly, local)) return true;
  for (let i = 0; i < poly.length; i++) {
    if (distanceToSegment(local, poly[i], poly[(i + 1) % poly.length]) <= tol) return true;
  }
  return false;
}

/** p にある最前面の部品。配列の後ろほど上に描かれるので、後ろから探す。 */
export function topmostPartAt(parts: Part[], p: Vec2, tol: number): Part | undefined {
  for (let i = parts.length - 1; i >= 0; i--) {
    if (pointInPart(parts[i], p, tol)) return parts[i];
  }
  return undefined;
}

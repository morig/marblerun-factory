import {
  CANNON_PATH,
  CANNON_SPEED,
  CANNON_SPEED_JITTER,
  FIXED_DT,
  GHOST_ANGLE_EPS,
  GHOST_POS_EPS,
  GHOST_SECONDS,
  GRAVITY,
  MARBLE_OUT_MARGIN,
  PHYSICS_SUBSTEPS,
} from '../config';
import { courseBottom, isFree } from '../model/course';
import type { Course, ForcePart, Pose, Vec2 } from '../model/types';
import { cannonMuzzlePoint } from '../physics/forces';
import { buildWorld } from '../physics/world';

/** pose が null なら、その部品はコースの外へ落ちて消える。 */
export interface Ghost {
  partId: string;
  pose: Pose | null;
}

/**
 * マーブルなしでコースを GHOST_SECONDS 秒進め、レース開始時に勝手に動く自由部品を返す（DES-08）。
 * 力部品も働く。動かない部品は含めない。コースの部品の順に並べる。
 */
export function computeGhosts(course: Course): Ghost[] {
  const freeParts = course.parts.filter(isFree);
  if (freeParts.length === 0) return [];

  const world = buildWorld(course);
  try {
    const steps = Math.round(GHOST_SECONDS / FIXED_DT);
    for (let i = 0; i < steps; i++) world.step();
    const finals = world.partPoses();

    const ghosts: Ghost[] = [];
    for (const part of freeParts) {
      const end = finals.get(part.id) ?? null;
      if (end === null || hasMoved(part, end)) ghosts.push({ partId: part.id, pose: end });
    }
    return ghosts;
  } finally {
    world.dispose();
  }
}

function hasMoved(from: Pose, to: Pose): boolean {
  return (
    Math.hypot(to.x - from.x, to.y - from.y) > GHOST_POS_EPS ||
    Math.abs(angleDelta(from.angle, to.angle)) > GHOST_ANGLE_EPS
  );
}

/** to − from を (−π, π] にしたもの。 */
function angleDelta(from: number, to: number): number {
  const twoPi = 2 * Math.PI;
  let d = (to - from) % twoPi;
  if (d > Math.PI) d -= twoPi;
  else if (d <= -Math.PI) d += twoPi;
  return d;
}

/** 大砲の通り道の両端。どちらも砲口の先から始まる点の並びで、slow は一番遅い弾、fast は一番速い弾の軌跡。 */
export interface CannonPath {
  slow: Vec2[];
  fast: Vec2[];
}

/**
 * 大砲の弾の通り道（DES-08。REQ-EDT-09）。砲口の先から砲口方向へ、レースでいちばん遅い速さ（CANNON_SPEED × (1 − CANNON_SPEED_JITTER)）と
 * いちばん速い速さ（× (1 + CANNON_SPEED_JITTER)）で撃った弾の軌跡を、CANNON_PATH.sampleSteps ステップごとの点で返す。
 * 物理と同じ積分（Rapier は 1 ステップを PHYSICS_SUBSTEPS 個の小刻みに分け、その小刻みごとに v を先に、x を後に更新する）で、他の部品にはぶつからない。
 * 弾の中心が左右の壁（x = 0, 幅）に届くか、落下の線（courseBottom + MARBLE_OUT_MARGIN）を越えるか、CANNON_PATH.seconds たったら止める
 * （届いたステップの点を最後に入れる）。部品の数によらない軽い計算で、ゴーストの再計算とは別に描くたびに求めてよい。
 */
export function cannonPath(part: ForcePart, course: Course): CannonPath {
  const muzzle = cannonMuzzlePoint(part);
  const dir = { x: Math.cos(part.angle), y: Math.sin(part.angle) };
  const outY = courseBottom(course) + MARBLE_OUT_MARGIN;
  const shoot = (speed: number): Vec2[] => {
    const points: Vec2[] = [muzzle];
    let { x, y } = muzzle;
    let vx = dir.x * speed;
    let vy = dir.y * speed;
    const steps = Math.round(CANNON_PATH.seconds / FIXED_DT);
    const h = FIXED_DT / PHYSICS_SUBSTEPS;
    for (let step = 1; step <= steps; step++) {
      for (let sub = 0; sub < PHYSICS_SUBSTEPS; sub++) {
        vy += GRAVITY * h;
        x += vx * h;
        y += vy * h;
      }
      const out = x <= 0 || x >= course.width || y > outY;
      if (out || step % CANNON_PATH.sampleSteps === 0) points.push({ x, y });
      if (out) break;
    }
    return points;
  };
  return {
    slow: shoot(CANNON_SPEED * (1 - CANNON_SPEED_JITTER)),
    fast: shoot(CANNON_SPEED * (1 + CANNON_SPEED_JITTER)),
  };
}

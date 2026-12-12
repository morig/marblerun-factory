import { FIXED_DT, GHOST_ANGLE_EPS, GHOST_POS_EPS, GHOST_SECONDS } from '../config';
import { isFree } from '../model/course';
import type { Course, Pose } from '../model/types';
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

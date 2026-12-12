import type { ColliderDesc } from '@dimforge/rapier2d-compat';
import type { Part } from '../model/types';
import { colliderSpec } from './colliders';
import { getRapier } from './rapier';

/** colliderSpec を Rapier の形にする。素材と衝突グループはまだ付けない。レースの世界と問い合わせ用の世界が共有する。 */
export function colliderDescOf(part: Part): ColliderDesc {
  const R = getRapier();
  const spec = colliderSpec(part);
  switch (spec.type) {
    case 'ball':
      return R.ColliderDesc.ball(spec.r);
    case 'cuboid':
      return R.ColliderDesc.cuboid(spec.hx, spec.hy);
    case 'convex': {
      const hull = R.ColliderDesc.convexHull(new Float32Array(spec.points.flatMap((p) => [p.x, p.y])));
      if (!hull) throw new Error(`Part ${part.id}: cannot build a convex collider from its outline`);
      return hull;
    }
  }
}

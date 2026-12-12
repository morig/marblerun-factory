import type { Collider, World } from '@dimforge/rapier2d-compat';
import type { Part } from '../model/types';
import { colliderDescOf } from './colliderDesc';
import { getRapier } from './rapier';

/** 配置の判定に使う、問い合わせ専用の物理世界（DES-09）。時間は進めない。 */
export interface QueryWorld {
  /**
   * part を真下へ最大 maxDistance まで投げ、最初に当たるまでの距離を返す。当たらなければ null。
   * スタート・ゴールは無視する（レースでは固体ではないので、載せると空中に浮く）。
   */
  castDown(part: Part, maxDistance: number): number | null;
  /** part が、filter を通る部品のどれかと重なるか。スタート・ゴールも矩形として含まれる。 */
  intersects(part: Part, filter: (other: Part) => boolean): boolean;
  dispose(): void;
}

/** スタート・ゴールの目印。レースの物理では固体の剛体を持たない。 */
export function isMarker(part: Part): boolean {
  return part.kind === 'start' || part.kind === 'goal';
}

/** parts をすべて固定の固体として置いた問い合わせ用の世界を作る。 */
export function buildQueryWorld(parts: Part[]): QueryWorld {
  return new RapierQueryWorld(parts);
}

class RapierQueryWorld implements QueryWorld {
  private readonly world: World;
  private readonly owners = new Map<number, Part>();

  constructor(parts: Part[]) {
    const R = getRapier();
    this.world = new R.World({ x: 0, y: 0 });
    for (const part of parts) {
      const desc = colliderDescOf(part).setTranslation(part.x, part.y).setRotation(part.angle);
      this.owners.set(this.world.createCollider(desc).handle, part);
    }
    // 作ったばかりのコライダーは、1回 step するまで問い合わせに現れない（Rapier 0.21 で確認済み）。固定のものしかないので何も動かない。
    this.world.step();
  }

  castDown(part: Part, maxDistance: number): number | null {
    const hit = this.world.castShape(
      { x: part.x, y: part.y },
      part.angle,
      { x: 0, y: 1 },
      colliderDescOf(part).shape,
      0,
      maxDistance,
      true,
      undefined,
      undefined,
      undefined,
      undefined,
      (collider) => !isMarker(this.ownerOf(collider)),
    );
    return hit ? hit.time_of_impact : null;
  }

  intersects(part: Part, filter: (other: Part) => boolean): boolean {
    const hit = this.world.intersectionWithShape(
      { x: part.x, y: part.y },
      part.angle,
      colliderDescOf(part).shape,
      undefined,
      undefined,
      undefined,
      undefined,
      (collider) => filter(this.ownerOf(collider)),
    );
    return hit !== null;
  }

  dispose(): void {
    this.world.free();
    this.owners.clear();
  }

  private ownerOf(collider: Collider): Part {
    const part = this.owners.get(collider.handle);
    if (!part) throw new Error(`Query collider ${collider.handle} has no owner`);
    return part;
  }
}

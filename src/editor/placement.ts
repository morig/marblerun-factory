import { SNAP_ANGLE, SNAP_DISTANCE, SNAP_GAP, SNAP_LIFT_STEP } from '../config';
import { isFree } from '../model/course';
import { partAabb, topmostPartAt, worldToLocal } from '../model/geometry';
import type { Course, Part, Vec2 } from '../model/types';
import { buildQueryWorld, isMarker, type QueryWorld } from '../physics/query';

export type PlaceResult = { ok: true; part: Part } | { ok: false; reason: 'overlap' };
export type NailResult = { ok: true; partId: string; local: Vec2 } | { ok: false; reason: 'no-free-part' };

const QUARTER_TURN = Math.PI / 2;

/**
 * 置こうとする部品を整えて、置けるか調べる（DES-09）。
 * 1. 角度を直す（自由部品のみ） 2. コースの中へ収める 3. 下へ吸着する（自由部品のみ） 4. 重なりを調べる。
 * course と candidate は書き換えない。candidate と同じ id の部品は、元の位置も含めて判定から除く。
 */
export function placePart(course: Course, candidate: Part): PlaceResult {
  const free = isFree(candidate);
  let part: Part = free ? { ...candidate, angle: straightened(candidate.angle) } : { ...candidate };
  part = keptInside(course, part);

  const world = buildQueryWorld(course.parts.filter((p) => p.id !== candidate.id));
  try {
    if (free) part = snappedDown(world, part);
    // 自分か相手のどちらかが自由部品なら、重なってはいけない。固定どうしは重なってよい。
    const blocked = world.intersects(part, free ? () => true : isFree);
    return blocked ? { ok: false, reason: 'overlap' } : { ok: true, part };
  } finally {
    world.dispose();
  }
}

/** 点を含む一番上の自由部品に、くぎを打てる。くぎの位置は部品のローカル座標で返す（REQ-PRT-04）。 */
export function placeNail(course: Course, point: Vec2): NailResult {
  const part = topmostPartAt(course.parts.filter(isFree), point, 0);
  if (!part) return { ok: false, reason: 'no-free-part' };
  return { ok: true, partId: part.id, local: worldToLocal(part, point) };
}

/** 90° の倍数から SNAP_ANGLE 以内ならその角度に。回転数は入力のまま（-3° は 0、92° は 90°）。 */
function straightened(angle: number): number {
  const turns = Math.round(angle / QUARTER_TURN);
  const target = turns === 0 ? 0 : turns * QUARTER_TURN; // -0 にしない
  return Math.abs(angle - target) <= SNAP_ANGLE ? target : angle;
}

/** 外接矩形がコースの中に入るよう中心を動かす。大きすぎる軸は中央に置く。 */
function keptInside(course: Course, part: Part): Part {
  const box = partAabb(part);
  const dx = shiftInto(box.minX, box.maxX, course.width);
  const dy = shiftInto(box.minY, box.maxY, course.height);
  return dx === 0 && dy === 0 ? part : { ...part, x: part.x + dx, y: part.y + dy };
}

/** [min, max] を [0, limit] に入れるための移動量。入りきらなければ中央に合わせる。 */
function shiftInto(min: number, max: number, limit: number): number {
  if (max - min > limit) return limit / 2 - (min + max) / 2;
  if (min < 0) return -min;
  if (max > limit) return limit - max;
  return 0;
}

/**
 * 最初からめり込んでいれば SNAP_LIFT_STEP 刻みで SNAP_DISTANCE まで持ち上げて抜け、
 * そこから真下へ SNAP_DISTANCE まで投げて、当たったら SNAP_GAP だけ空けて載せる。
 * 持ち上げても抜けなければ元の位置のまま返し、呼び出し側の重なり判定に任せる。
 * スタート・ゴールは固体ではないので、めり込みにも吸着にも数えない。
 */
function snappedDown(world: QueryWorld, part: Part): Part {
  const solid = (other: Part): boolean => !isMarker(other);
  let resting = part;
  if (world.intersects(part, solid)) {
    const lifted = liftedClear(world, part, solid);
    if (!lifted) return part;
    resting = lifted;
  }
  const distance = world.castDown(resting, SNAP_DISTANCE);
  return distance === null ? resting : { ...resting, y: resting.y + Math.max(0, distance - SNAP_GAP) };
}

/** 重なりが解ける最小の持ち上げ位置。SNAP_DISTANCE まで持ち上げても抜けなければ null。 */
function liftedClear(world: QueryWorld, part: Part, solid: (other: Part) => boolean): Part | null {
  let lift = 0;
  while (lift < SNAP_DISTANCE) {
    lift = Math.min(lift + SNAP_LIFT_STEP, SNAP_DISTANCE);
    const candidate = { ...part, y: part.y - lift };
    if (!world.intersects(candidate, solid)) return candidate;
  }
  return null;
}

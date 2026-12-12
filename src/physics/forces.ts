import type { Collider, RigidBody, World } from '@dimforge/rapier2d-compat';
import {
  CANNON_COOLDOWN,
  CANNON_EXIT_GAP,
  CANNON_MAX_RADIUS,
  CANNON_SPEED,
  CANNON_SPEED_JITTER,
  CANNON_SPEED_STEP,
  FAN_ACCEL,
  FAN_RANGE,
  FIXED_DT,
  SPRING_COOLDOWN,
  SPRING_SENSOR,
  SPRING_SPEED,
} from '../config';
import { localToWorld, worldToLocal } from '../model/geometry';
import type { ForceKind, ForcePart, Part, Vec2 } from '../model/types';
import { getRapier } from './rapier';

/** 力部品が発動した（ばね・大砲）。扇風機は毎ステップ働くので数えない。 */
export interface Launch {
  partId: string;
  kind: 'spring' | 'cannon';
}

/** 部品のローカル座標にあるセンサーの箱。x, y は中心、hx, hy は半分の大きさ。 */
export interface SensorBox {
  x: number;
  y: number;
  hx: number;
  hy: number;
}

export function isForcePart(part: Part): part is ForcePart {
  return part.kind === 'spring' || part.kind === 'cannon' || part.kind === 'fan';
}

/** 力部品のセンサー（DES-06）。ばね: −y の面に厚さ SPRING_SENSOR。大砲: 後端の真上の h×h の入口。扇風機: 前面から FAN_RANGE、幅 h。 */
export function forceSensorBox(part: ForcePart): SensorBox {
  const { w, h } = part;
  switch (part.kind) {
    case 'spring':
      return { x: 0, y: -h / 2 - SPRING_SENSOR / 2, hx: w / 2, hy: SPRING_SENSOR / 2 };
    case 'cannon':
      return { x: -w / 2 + h / 2, y: -h, hx: h / 2, hy: h / 2 };
    case 'fan':
      return { x: w / 2 + FAN_RANGE / 2, y: 0, hx: FAN_RANGE / 2, hy: h / 2 };
  }
}

/** ばねが物体を押し出す向き（ローカル −y を回した単位ベクトル）。 */
export function springNormal(part: ForcePart): Vec2 {
  return { x: Math.sin(part.angle), y: -Math.cos(part.angle) };
}

/** 大砲の入口（世界座標の中心）。 */
export function cannonIntakeCenter(part: ForcePart): Vec2 {
  const box = forceSensorBox(part);
  return localToWorld(part, { x: box.x, y: box.y });
}

/** 大砲の砲口の先（世界座標）。撃たれた物体はここへ移される。 */
/**
 * 大砲の弾の速さ。rng があれば CANNON_SPEED を ±CANNON_SPEED_JITTER の範囲で CANNON_SPEED_STEP 刻みにずらす
 * （61 段階を一様に。rng を 1 回だけ使う）。なければ CANNON_SPEED のまま。向きは変えない。
 */
export function cannonShotSpeed(rng?: () => number): number {
  if (!rng) return CANNON_SPEED;
  const n = Math.round(CANNON_SPEED_JITTER / CANNON_SPEED_STEP);
  const k = Math.min(2 * n, Math.floor(rng() * (2 * n + 1))) - n;
  return CANNON_SPEED * (1 + k * CANNON_SPEED_STEP);
}

export function cannonMuzzlePoint(part: ForcePart): Vec2 {
  return localToWorld(part, { x: part.w / 2 + CANNON_EXIT_GAP, y: 0 });
}

/** 物体の中心を通る外接円の半径。剛体の原点から、コライダーの形のいちばん遠い点まで。 */
function circumradius(body: RigidBody): number {
  const R = getRapier();
  let radius = 0;
  for (let i = 0; i < body.numColliders(); i++) {
    const shape = body.collider(i).shape;
    if (shape instanceof R.Ball) {
      radius = Math.max(radius, shape.radius);
    } else if (shape instanceof R.Cuboid) {
      radius = Math.max(radius, Math.hypot(shape.halfExtents.x, shape.halfExtents.y));
    } else if (shape instanceof R.ConvexPolygon) {
      for (let k = 0; k + 1 < shape.vertices.length; k += 2) {
        radius = Math.max(radius, Math.hypot(shape.vertices[k], shape.vertices[k + 1]));
      }
    }
  }
  return radius;
}

/** 間隔はシミュレーションの時間（ステップ数 × FIXED_DT）で測る。 */
const toSteps = (seconds: number): number => Math.round(seconds / FIXED_DT);
const SPRING_COOLDOWN_STEPS = toSteps(SPRING_COOLDOWN);
const CANNON_COOLDOWN_STEPS = toSteps(CANNON_COOLDOWN);

interface Fan {
  part: ForcePart;
  sensor: Collider;
  /** 風向き（世界座標の単位ベクトル）。 */
  dir: Vec2;
}

interface Cannon {
  part: ForcePart;
  sensor: Collider;
  /** 入口の箱（ローカル座標）。 */
  intake: SensorBox;
  dir: Vec2;
  muzzle: Vec2;
}

/**
 * ばね・大砲・扇風機の働き（DES-06）。world.ts だけが使う。
 * センサーはどれも、マーブルと自由部品（dynamic な物体）にだけ反応する。
 * - ばね: 入った瞬間（world.ts がイベントで onSensorEnter を呼ぶ）。
 * - 大砲・扇風機: 毎ステップ beforeStep() が、センサーと重なっている物体を調べる。
 */
export class ForceSystem {
  private readonly springs = new Map<string, ForcePart>();
  private readonly cannons: Cannon[] = [];
  private readonly fans: Fan[] = [];
  /** 物体のハンドル → (力部品の id → この step 番号になるまでは発動しない)。 */
  private readonly cooldowns = new Map<number, Map<string, number>>();
  /** くぎのジョイントを持つ剛体のハンドル。大砲は撃たない（移すとジョイントと争う）。 */
  private readonly nailed = new Set<number>();
  private pending: Launch[] = [];
  /** 今のステップの番号。beforeStep() が進める。 */
  private tick = 0;

  /**
   * rng はレースの乱数（RaceSim が渡す）。あれば大砲の弾ごとに速さと向きを少しずらす。
   * なければ（エディタの下見など）毎回まったく同じに撃つ。
   */
  constructor(
    private readonly world: World,
    private readonly rng?: () => number,
  ) {}

  /** 力部品のセンサーのコライダーを登録する。 */
  addSensor(part: ForcePart, sensor: Collider): void {
    const dir = { x: Math.cos(part.angle), y: Math.sin(part.angle) };
    switch (part.kind) {
      case 'spring':
        this.springs.set(part.id, part);
        break;
      case 'cannon':
        this.cannons.push({ part, sensor, intake: forceSensorBox(part), dir, muzzle: cannonMuzzlePoint(part) });
        break;
      case 'fan':
        this.fans.push({ part, sensor, dir });
        break;
    }
  }

  /** world.step() の直前に呼ぶ。扇風機が風を送り、大砲が撃つ。 */
  beforeStep(): void {
    this.tick += 1;
    for (const fan of this.fans) this.blow(fan);
    for (const cannon of this.cannons) this.shoot(cannon);
  }

  /** センサーに物体が入った。ばねだけがここで働く（大砲と扇風機は beforeStep で調べる）。 */
  onSensorEnter(sensorId: string, role: ForceKind, body: RigidBody): void {
    if (role !== 'spring') return;
    const spring = this.springs.get(sensorId);
    if (!spring || !this.claim(sensorId, body, SPRING_COOLDOWN_STEPS)) return;
    const n = springNormal(spring);
    const v = body.linvel();
    const along = v.x * n.x + v.y * n.y;
    body.setLinvel(
      { x: v.x - along * n.x + SPRING_SPEED * n.x, y: v.y - along * n.y + SPRING_SPEED * n.y },
      true,
    );
    this.pending.push({ partId: sensorId, kind: 'spring' });
  }

  /** この剛体はくぎのジョイントを持つ。大砲に撃たれない。 */
  markNailed(body: RigidBody): void {
    this.nailed.add(body.handle);
  }

  /** ここまでに発動した分を返して空にする。 */
  takeLaunches(): Launch[] {
    const launches = this.pending;
    this.pending = [];
    return launches;
  }

  /** 剛体を消す前に呼ぶ。その物体についての記録を捨てる。 */
  forget(body: RigidBody): void {
    this.cooldowns.delete(body.handle);
    this.nailed.delete(body.handle);
  }

  // ---- 内部 ----

  /** 間隔があいていれば発動の記録をつけて true。間隔の途中なら false。 */
  private claim(partId: string, body: RigidBody, cooldownSteps: number): boolean {
    let byPart = this.cooldowns.get(body.handle);
    if (!byPart) {
      byPart = new Map();
      this.cooldowns.set(body.handle, byPart);
    }
    if (this.tick < (byPart.get(partId) ?? 0)) return false;
    byPart.set(partId, this.tick + cooldownSteps);
    return true;
  }

  /** センサーと重なっている dynamic な剛体。前のステップの終わりの状態。 */
  private overlapping(sensor: Collider): RigidBody[] {
    const found: RigidBody[] = [];
    // 消したばかりの剛体のコライダーは、次のステップまで交差の表に残っていて、null で届く。
    this.world.intersectionPairsWith(sensor, (other: Collider | null) => {
      const body = other?.parent();
      if (body?.isDynamic()) found.push(body);
    });
    return found;
  }

  private blow(fan: Fan): void {
    for (const body of this.overlapping(fan.sensor)) {
      const d = worldToLocal(fan.part, body.translation()).x - fan.part.w / 2;
      const fall = 1 - Math.min(Math.max(d, 0), FAN_RANGE) / FAN_RANGE;
      const impulse = body.mass() * FAN_ACCEL * fall * FIXED_DT;
      if (impulse > 0) body.applyImpulse({ x: fan.dir.x * impulse, y: fan.dir.y * impulse }, true);
    }
  }

  private shoot(cannon: Cannon): void {
    const { part, intake } = cannon;
    for (const body of this.overlapping(cannon.sensor)) {
      // 触れただけでは撃たない。中心が入口の中にあるときだけ。
      const at = worldToLocal(part, body.translation());
      if (Math.abs(at.x - intake.x) > intake.hx || Math.abs(at.y - intake.y) > intake.hy) continue;
      if (circumradius(body) > CANNON_MAX_RADIUS || this.nailed.has(body.handle)) continue;
      if (!this.claim(part.id, body, CANNON_COOLDOWN_STEPS)) continue;
      body.setTranslation(cannon.muzzle, true);
      const speed = cannonShotSpeed(this.rng);
      body.setLinvel({ x: cannon.dir.x * speed, y: cannon.dir.y * speed }, true);
      body.setAngvel(0, true);
      this.pending.push({ partId: part.id, kind: 'cannon' });
    }
  }
}
